import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createSupabaseFetch, isWriteRequest, pendingWriteCount } from './supabaseFetch'

// Which successful requests drop the cache (invalidateCacheAfterWrite).
describe('isWriteRequest', () => {
  const base = 'https://x.supabase.co/rest/v1'

  it('treats every non-GET table request as a write and a GET as a read', () => {
    expect(isWriteRequest(`${base}/leads?id=eq.1`, 'PATCH')).toBe(true)
    expect(isWriteRequest(`${base}/activities`, 'POST')).toBe(true)
    expect(isWriteRequest(`${base}/leads?id=eq.1`, 'GET')).toBe(false)
  })

  it('treats a function call as a read unless it is one of the writing functions', () => {
    expect(isWriteRequest(`${base}/rpc/leads_needing_attention`, 'POST')).toBe(false)
    expect(isWriteRequest(`${base}/rpc/last_activity_per_lead`, 'POST')).toBe(false)
    expect(isWriteRequest(`${base}/rpc/rfq_approve`, 'POST')).toBe(true)
    expect(isWriteRequest(`${base}/rpc/rfq_send_back`, 'POST')).toBe(true)
    expect(isWriteRequest(`${base}/rpc/rfq_withdraw?select=*`, 'POST')).toBe(true)
    expect(isWriteRequest(`${base}/rpc/delete_lead_totally`, 'POST')).toBe(true)
    // Post-sales (Schema/migration_post_sales.sql): the token actions write,
    // the accountant's list is a read.
    expect(isWriteRequest(`${base}/rpc/order_record_booking`, 'POST')).toBe(true)
    expect(isWriteRequest(`${base}/rpc/order_correct_booking`, 'POST')).toBe(true)
    expect(isWriteRequest(`${base}/rpc/accountant_orders`, 'POST')).toBe(false)
  })

  it('matches a writing function by its whole name, not a prefix of another', () => {
    expect(isWriteRequest(`${base}/rpc/delete_lead_totally_preview`, 'POST')).toBe(false)
  })
})

// WebKit's wording for a request that never reached the server — the exact
// failure the iOS PWA hit on every first Save (see supabaseFetch.js).
const networkError = () => new TypeError('Load failed')

const ok = (body = 'ok') => new Response(body, { status: 200 })

// A request that never answers. Real fetch rejects with an AbortError when its
// signal fires, and the wrapper's timeout works by firing that signal — so a
// mock that ignored it would hang forever and prove nothing.
const hangs = () => (_url, init) =>
  new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })

// The wrapper sleeps between attempts and arms a 20s timeout, so every test
// that expects a retry has to drive the clock. Kicking the timers forward in
// a loop (rather than by a fixed amount) lets one helper serve both the
// 250ms backoff and the 20s timeout without each test knowing which it needs.
async function settle(promise) {
  const result = promise.then(
    (value) => ({ value }),
    (error) => ({ error })
  )
  for (let i = 0; i < 40; i++) {
    await vi.advanceTimersByTimeAsync(1000)
  }
  return result
}

describe('createSupabaseFetch', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('passes a successful request straight through, with no retry', async () => {
    const base = vi.fn().mockResolvedValue(ok('hello'))
    const { value } = await settle(createSupabaseFetch(base)('/leads', { method: 'PATCH' }))

    expect(base).toHaveBeenCalledTimes(1)
    expect(await value.text()).toBe('hello')
  })

  // The bug itself: a PATCH is what saving a lead's Sales progress, stage or
  // any other edit sends, and postgrest-js re-throws these on the first
  // network failure rather than retrying. Recovering here is what turns the
  // rep's manual second tap into something they never have to do.
  it('retries a PATCH that fails with a network error, and succeeds', async () => {
    const base = vi.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(ok())
    const { value, error } = await settle(createSupabaseFetch(base)('/leads', { method: 'PATCH' }))

    expect(error).toBeUndefined()
    expect(base).toHaveBeenCalledTimes(2)
    expect(value.status).toBe(200)
  })

  it('retries an idempotent request up to three attempts, then gives up', async () => {
    const base = vi.fn().mockRejectedValue(networkError())
    const { error } = await settle(createSupabaseFetch(base)('/leads', { method: 'DELETE' }))

    expect(base).toHaveBeenCalledTimes(3)
    expect(error.message).toBe('Load failed')
  })

  it('retries a POST once on a network error — the rep does this by hand today', async () => {
    const base = vi.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(ok())
    const { value, error } = await settle(createSupabaseFetch(base)('/activities', { method: 'POST' }))

    expect(error).toBeUndefined()
    expect(base).toHaveBeenCalledTimes(2)
    expect(value.status).toBe(200)
  })

  it('never retries a POST more than once, so a failing insert cannot fan out', async () => {
    const base = vi.fn().mockRejectedValue(networkError())
    const { error } = await settle(createSupabaseFetch(base)('/activities', { method: 'POST' }))

    expect(base).toHaveBeenCalledTimes(2)
    expect(error.message).toBe('Load failed')
  })

  // The duplicate-write guard. A rejection means the request was never
  // delivered; a TIMEOUT leaves open whether the server already ran it, so a
  // POST that times out must be reported, never re-sent.
  it('does not retry a POST that times out', async () => {
    const base = vi.fn().mockImplementation(hangs())
    const { error } = await settle(createSupabaseFetch(base)('/activities', { method: 'POST' }))

    expect(base).toHaveBeenCalledTimes(1)
    expect(error).toBeInstanceOf(TypeError)
    expect(error.message).toMatch(/timed out/i)
  })

  it('does retry an idempotent request that times out', async () => {
    const base = vi
      .fn()
      .mockImplementationOnce(hangs())
      .mockResolvedValue(ok())
    const { value, error } = await settle(createSupabaseFetch(base)('/leads', { method: 'PATCH' }))

    expect(error).toBeUndefined()
    expect(base).toHaveBeenCalledTimes(2)
    expect(value.status).toBe(200)
  })

  // A superseded navigation or an unmounting component cancels its own
  // request on purpose. Reissuing it would resurrect work that was
  // deliberately abandoned.
  it('never retries a request the caller aborted', async () => {
    const controller = new AbortController()
    const base = vi.fn().mockImplementation(hangs())

    const promise = createSupabaseFetch(base)('/leads', { method: 'GET', signal: controller.signal })
    controller.abort()
    const { error } = await settle(promise)

    expect(base).toHaveBeenCalledTimes(1)
    expect(error.name).toBe('AbortError')
  })

  it('leaves an HTTP error response alone — a 500 is the server answering, not a dropped connection', async () => {
    const base = vi.fn().mockResolvedValue(new Response('boom', { status: 500 }))
    const { value } = await settle(createSupabaseFetch(base)('/leads', { method: 'PATCH' }))

    expect(base).toHaveBeenCalledTimes(1)
    expect(value.status).toBe(500)
  })

  // The 2026-09-21 outage: "current transaction is aborted, commands ignored
  // until end of transaction block". The request was refused at BEGIN on a
  // pooled connection some earlier request had left broken, so nothing ran —
  // the same request on another connection succeeds.
  describe('server errors proving the request never ran', () => {
    const pgError = (code, status = 500) => () =>
      new Response(JSON.stringify({ code, message: `pg ${code}`, details: null, hint: null }), {
        status,
        headers: { 'content-type': 'application/json' },
      })

    it('retries a read refused with 25P02, and succeeds', async () => {
      const base = vi.fn().mockImplementationOnce(pgError('25P02')).mockResolvedValue(ok('row'))
      const { value } = await settle(createSupabaseFetch(base)('/rest/v1/employees', { method: 'GET' }))

      expect(base).toHaveBeenCalledTimes(2)
      expect(await value.text()).toBe('row')
    })

    it('retries a POST refused with 25P02 — its transaction never began, so this cannot duplicate', async () => {
      const base = vi.fn().mockImplementationOnce(pgError('25P02')).mockResolvedValue(ok())
      const { value } = await settle(createSupabaseFetch(base)('/rest/v1/activities', { method: 'POST' }))

      expect(base).toHaveBeenCalledTimes(2)
      expect(value.status).toBe(200)
    })

    it('retries a pool-acquisition timeout (PGRST003, a 504)', async () => {
      const base = vi.fn().mockImplementationOnce(pgError('PGRST003', 504)).mockResolvedValue(ok())
      const { value } = await settle(createSupabaseFetch(base)('/rest/v1/leads', { method: 'POST' }))

      expect(base).toHaveBeenCalledTimes(2)
      expect(value.status).toBe(200)
    })

    it('hands the real error back, body intact, once the attempts run out', async () => {
      const base = vi.fn().mockImplementation(pgError('25P02'))
      const { value } = await settle(createSupabaseFetch(base)('/rest/v1/employees', { method: 'GET' }))

      expect(base).toHaveBeenCalledTimes(3)
      expect(value.status).toBe(500)
      expect((await value.json()).code).toBe('25P02')
    })

    it('does NOT retry a statement timeout (57014) — asking twice only adds load', async () => {
      const base = vi.fn().mockImplementation(pgError('57014'))
      const { value } = await settle(createSupabaseFetch(base)('/rest/v1/leads', { method: 'GET' }))

      expect(base).toHaveBeenCalledTimes(1)
      expect(value.status).toBe(500)
    })

    it('retries PGRST001 for a read but never for a POST, which may have landed', async () => {
      const read = vi.fn().mockImplementationOnce(pgError('PGRST001', 503)).mockResolvedValue(ok())
      await settle(createSupabaseFetch(read)('/rest/v1/leads', { method: 'GET' }))
      expect(read).toHaveBeenCalledTimes(2)

      const write = vi.fn().mockImplementation(pgError('PGRST001', 503))
      const { value } = await settle(createSupabaseFetch(write)('/rest/v1/leads', { method: 'POST' }))
      expect(write).toHaveBeenCalledTimes(1)
      expect(value.status).toBe(503)
    })
  })

  it('defaults to GET when no method is given', async () => {
    const base = vi.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(ok())
    const { value } = await settle(createSupabaseFetch(base)('/leads'))

    expect(base).toHaveBeenCalledTimes(2)
    expect(value.status).toBe(200)
  })
})

// The row-cap guardrail (fixed 2026-09-04, see fetchAllRows.js): a query with
// no .limit()/.range() does not mean "every row" — PostgREST silently caps the
// response at the project's max-rows setting and says nothing when it does.
// This is the runtime tripwire for a future unpaged query that slips past the
// static review fetchAllRows.test.js asks for.
describe('createSupabaseFetch — silent-truncation guardrail', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const rangedResponse = (contentRange) =>
    new Response('[]', { status: 206, headers: { 'content-range': contentRange } })

  it('warns when an unpaged request comes back truncated with a known total', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const base = vi.fn().mockResolvedValue(rangedResponse('0-999/1204'))

    await settle(createSupabaseFetch(base)('https://x.supabase.co/rest/v1/leads?select=id', { method: 'GET' }))

    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toMatch(/leads/)
    expect(warn.mock.calls[0][0]).toMatch(/1000 of 1204/)
    warn.mockRestore()
  })

  it('warns on a truncated response even when the total is unknown (no count requested)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const base = vi.fn().mockResolvedValue(rangedResponse('0-999/*'))

    await settle(createSupabaseFetch(base)('https://x.supabase.co/rest/v1/leads?select=id', { method: 'GET' }))

    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('does not warn when the request already carries an explicit limit (fetchAllRows-style paging)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const base = vi.fn().mockResolvedValue(rangedResponse('0-999/1204'))

    await settle(
      createSupabaseFetch(base)('https://x.supabase.co/rest/v1/leads?select=id&offset=0&limit=1000', { method: 'GET' })
    )

    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('does not warn when nothing was actually truncated', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const base = vi.fn().mockResolvedValue(rangedResponse('0-14/15'))

    await settle(createSupabaseFetch(base)('https://x.supabase.co/rest/v1/employees?select=id', { method: 'GET' }))

    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('does not warn on a small table returning under the cap with no known total', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const base = vi.fn().mockResolvedValue(rangedResponse('0-14/*'))

    await settle(createSupabaseFetch(base)('https://x.supabase.co/rest/v1/employees?select=id', { method: 'GET' }))

    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('does not warn on a write — the guardrail only ever inspects reads', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const base = vi.fn().mockResolvedValue(rangedResponse('0-999/1204'))

    await settle(createSupabaseFetch(base)('https://x.supabase.co/rest/v1/leads', { method: 'PATCH' }))

    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('does not warn on a non-REST request (auth, storage)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const base = vi.fn().mockResolvedValue(rangedResponse('0-999/1204'))

    await settle(createSupabaseFetch(base)('https://x.supabase.co/auth/v1/token', { method: 'GET' }))

    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('never throws or blocks the response when the response carries no content-range at all', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const base = vi.fn().mockResolvedValue(new Response('[]', { status: 200 }))

    const { value } = await settle(
      createSupabaseFetch(base)('https://x.supabase.co/rest/v1/leads?select=id', { method: 'GET' })
    )

    expect(value.status).toBe(200)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('pendingWriteCount', () => {
  // Read by appUpdate.js, which must not reload the page to apply a new build
  // while a save is on the wire — a cancelled POST leaves it unknowable
  // whether the row was written, the same ambiguity this file already refuses
  // to guess at when it declines to retry a timed-out POST.
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('is zero at rest', () => {
    expect(pendingWriteCount()).toBe(0)
  })

  it('counts a write while it is in flight and clears it afterwards', async () => {
    let release
    const base = vi.fn(() => new Promise((resolve) => { release = resolve }))
    const pending = createSupabaseFetch(base)('/leads', { method: 'POST' })

    await vi.advanceTimersByTimeAsync(0)
    expect(pendingWriteCount()).toBe(1)

    release(ok())
    await settle(pending)
    expect(pendingWriteCount()).toBe(0)
  })

  it('does not count reads', async () => {
    let release
    const base = vi.fn(() => new Promise((resolve) => { release = resolve }))
    const pending = createSupabaseFetch(base)('/leads', { method: 'GET' })

    await vi.advanceTimersByTimeAsync(0)
    expect(pendingWriteCount()).toBe(0)

    release(ok())
    await settle(pending)
  })

  it('stays counted across the backoff between two attempts', async () => {
    // The whole point of counting around the retry LOOP rather than each
    // attempt: a write sleeping out its 250ms backoff is still an unfinished
    // save, and a gap here would let a reload slip straight through it.
    const base = vi
      .fn()
      .mockRejectedValueOnce(networkError())
      .mockImplementationOnce(() => {
        expect(pendingWriteCount()).toBe(1)
        return Promise.resolve(ok())
      })

    await settle(createSupabaseFetch(base)('/leads', { method: 'POST' }))
    expect(base).toHaveBeenCalledTimes(2)
    expect(pendingWriteCount()).toBe(0)
  })

  it('clears the count when a write fails outright', async () => {
    const base = vi.fn().mockRejectedValue(networkError())

    const { error } = await settle(createSupabaseFetch(base)('/leads', { method: 'POST' }))

    expect(error).toBeInstanceOf(TypeError)
    expect(pendingWriteCount()).toBe(0)
  })
})
