import { describe, expect, it } from 'vitest'
import { isOwnRfq, splitMyRfqs } from './myRfqs'

const lead = (extra = {}) => ({ owner_employee_id: 1, current_stage: 'rfq', quote_sent: false, quote_sent_at: null, ...extra })
const rfq = (id, extra = {}) => ({
  id,
  lead_id: id,
  status: 'with_technical',
  raised_by_employee_id: 1,
  raised_at: `2026-12-0${id}T10:00:00+00:00`,
  leads: lead(),
  ...extra,
})
const sentBack = (id, extra) => rfq(id, { status: 'sent_back', sent_back_at: `2026-12-1${id}T10:00:00+00:00`, ...extra })
const quoted = (id, extra) => rfq(id, { status: 'quoted', quote_received_at: `2026-12-1${id}T10:00:00+00:00`, ...extra })

const ids = (list) => list.map((r) => (r.rfq ?? r).id)

describe('splitMyRfqs', () => {
  it('puts waiting RFQs with the desk and finished ones in history, latest first', () => {
    const out = splitMyRfqs([rfq(1), sentBack(2), quoted(3), rfq(4, { status: 'withdrawn', withdrawn_at: '2026-12-20T10:00:00+00:00' })])
    expect(ids(out.withDesk)).toEqual([1])
    expect(ids(out.history)).toEqual([4, 3, 2])
  })

  it('asks for action on a sent-back RFQ and an unsent quote, oldest first', () => {
    const out = splitMyRfqs([quoted(3), sentBack(2)])
    expect(ids(out.needsYou)).toEqual([2, 3])
  })

  it('drops a quote already sent, and a closed or unreadable lead', () => {
    const out = splitMyRfqs([
      quoted(1, { leads: lead({ quote_sent: true, quote_sent_at: '2026-12-20' }) }),
      sentBack(2, { leads: lead({ current_stage: 'lost' }) }),
      sentBack(3, { leads: null }),
    ])
    expect(out.needsYou).toEqual([])
    expect(out.history).toHaveLength(3)
  })

  it('counts a sent-back RFQ as answered once the lead has a newer one, whoever raised it', () => {
    const rows = [sentBack(2), rfq(3, { lead_id: 2, raised_by_employee_id: 9 })]
    expect(splitMyRfqs(rows).needsYou).toEqual([])
    expect(splitMyRfqs(rows, (r) => r.raised_by_employee_id === 1).needsYou).toEqual([])
  })

  it('a withdrawn newer RFQ answers nothing', () => {
    const rows = [sentBack(2), rfq(3, { lead_id: 2, status: 'withdrawn' })]
    expect(ids(splitMyRfqs(rows).needsYou)).toEqual([2])
  })
})

describe('isOwnRfq', () => {
  it('is the raiser or the lead owner', () => {
    expect(isOwnRfq(rfq(1), 1)).toBe(true)
    expect(isOwnRfq(rfq(1, { raised_by_employee_id: 2 }), 1)).toBe(true)
    expect(isOwnRfq(rfq(1, { raised_by_employee_id: 2, leads: lead({ owner_employee_id: 2 }) }), 1)).toBe(false)
  })
})
