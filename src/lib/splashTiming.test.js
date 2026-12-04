import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  SPLASH_PASS_MS,
  SPLASH_MAX_MS,
  SPLASH_FADE_MS,
  takeSplashStart,
  holdSplash,
  hasFirstLoadPending,
} from './splashTiming'

describe('holdSplash', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  // fake timers drive Date.now, so it stands in for performance.now
  const run = (alreadyElapsed, isReady) => {
    vi.setSystemTime(10_000)
    const open = vi.fn()
    const stop = holdSplash(10_000 - alreadyElapsed, isReady, open, () => Date.now())
    return { open, stop }
  }

  it('always completes one pass, even with the numbers already in', () => {
    const { open } = run(100, () => true)
    vi.advanceTimersByTime(SPLASH_PASS_MS - 101)
    expect(open).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('runs a second pass when the numbers are not in, then opens anyway', () => {
    const { open } = run(0, () => false)
    vi.advanceTimersByTime(SPLASH_MAX_MS - 1)
    expect(open).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('waits for the end of the second pass when the account arrives during it', () => {
    const { open } = run(SPLASH_PASS_MS + 500, () => true)
    vi.advanceTimersByTime(SPLASH_PASS_MS - 501)
    expect(open).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('opens at once when both passes are already over', () => {
    const { open } = run(SPLASH_MAX_MS + 3000, () => false)
    vi.advanceTimersByTime(0)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('opens nothing after cleanup', () => {
    const { open, stop } = run(0, () => true)
    stop()
    vi.advanceTimersByTime(SPLASH_MAX_MS)
    expect(open).not.toHaveBeenCalled()
  })
})

describe('takeSplashStart', () => {
  it('uses the page splash time once, then the current time', () => {
    const win = { __vipSplashAt: 40 }
    expect(takeSplashStart(win, 900)).toBe(40)
    expect(takeSplashStart(win, 900)).toBe(900)
  })
})

describe('hasFirstLoadPending', () => {
  const client = (queries) => ({
    getQueryCache: () => ({
      findAll: () => queries.map(([observers, data, fetchStatus]) => ({
        getObserversCount: () => observers,
        state: { data, fetchStatus },
      })),
    }),
  })

  it('is true only for an on-screen query still waiting for its first answer', () => {
    expect(hasFirstLoadPending(client([[1, undefined, 'fetching']]))).toBe(true)
    expect(hasFirstLoadPending(client([[1, { data: [] }, 'fetching']]))).toBe(false) // refreshing saved numbers
    expect(hasFirstLoadPending(client([[0, undefined, 'fetching']]))).toBe(false) // not on screen
    expect(hasFirstLoadPending(client([[1, undefined, 'paused']]))).toBe(false) // offline
    expect(hasFirstLoadPending(client([]))).toBe(false)
  })
})

describe('the stylesheet and index.html agree with these numbers', () => {
  const css = readFileSync('src/vipsar-theme.css', 'utf8')
  const html = readFileSync('index.html', 'utf8')

  it('one pass is the bar animation', () => {
    const seconds = `${SPLASH_PASS_MS / 1000}s`
    expect(css).toContain(`animation: vip-loading-slide ${seconds}`)
    expect(html).toContain(`animation:vip-boot-slide ${seconds}`)
  })

  it('the fade is the leaving animation', () => {
    expect(css).toContain(`animation: vip-loading-fade-out ${String(SPLASH_FADE_MS / 1000).replace(/^0/, '')}s`)
  })
})
