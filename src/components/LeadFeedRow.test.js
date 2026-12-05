import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { buildFeedEntries, feedDay } from './LeadFeedRow'
import { rfqTrack } from './LeadRfqCard'

// Lead Detail's history rows and RFQ step track (brand v2, screen 6).

describe('buildFeedEntries', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 5, 12)) // 5 Dec 2026, noon local
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const input = {
    activities: [{ id: 1, activity_type: 'call', created_at: '2026-12-05 05:00:00', notes: 'Rang', employee_id: 2, employees: { name: 'Rahul Sharma' } }],
    stageHistory: [{ id: 1, stage: 'quote_submission', changed_at: '2026-12-02 05:00:00', employees: { name: 'Rahul Sharma' } }],
    ownerHistory: [{ id: 1, changed_at: '2026-11-01 05:00:00', old: { name: 'Aman Gill' }, new: { name: 'Rahul Sharma' }, changed_by_employee: { name: 'Raywant Beniwal' } }],
    remarks: [{ id: 1, body: 'Black frames', created_at: '2026-12-04 05:00:00', employees: { name: 'Neha Kapoor' } }],
  }

  it('merges every kind, newest first', () => {
    const kinds = buildFeedEntries(input).map((e) => e.kind)
    expect(kinds).toEqual(['activity', 'remark', 'stage', 'owner'])
  })

  it('names the stage and the owner change, with who did it beside the day', () => {
    const [, , stage, owner] = buildFeedEntries(input)
    expect(stage.title).toBe('Stage → Quote submission')
    expect(stage.when).toBe('2 Dec · Rahul')
    expect(owner.title).toBe('Owner → Rahul Sharma')
    expect(owner.notes).toBe('Was Aman Gill')
  })

  it('names today and yesterday, and shows the year once it isn\'t this one', () => {
    const [call, remark] = buildFeedEntries(input)
    expect(call.when).toMatch(/^Today, /)
    expect(remark.when).toMatch(/^Yesterday, /)
    expect(feedDay('2025-12-01 05:00:00')).toMatch(/2025/)
  })

  it('leaves remarks out when none are passed (the desktop Timeline)', () => {
    const kinds = buildFeedEntries({ ...input, remarks: [] }).map((e) => e.kind)
    expect(kinds).not.toContain('remark')
  })
})

describe('rfqTrack', () => {
  const base = { kind: 'rfq', raised_at: 'a', approved_at: 'b', lixil_raised_at: 'c', quote_received_at: 'd' }

  it('has the five real steps, the current one marked', () => {
    const t = rfqTrack({ ...base, status: 'with_estimation' })
    expect(t.map((s) => s.label)).toEqual(['Raised', 'Technical check', 'Estimation', 'With Lixil', 'Quote in'])
    expect(t.map((s) => s.state)).toEqual(['done', 'done', 'now', 'todo', 'todo'])
  })

  it('ends on Quote in once quoted', () => {
    expect(rfqTrack({ ...base, status: 'quoted' }).at(-1).state).toBe('now')
  })

  it('skips the technical check for a price revision', () => {
    const t = rfqTrack({ ...base, kind: 'price_revision', status: 'with_lixil' })
    expect(t.map((s) => s.label)).toEqual(['Started', 'Estimation', 'With Lixil', 'Quote in'])
    expect(t[2].state).toBe('now')
  })

  it('has no track for a sent-back or withdrawn RFQ', () => {
    expect(rfqTrack({ ...base, status: 'sent_back' })).toBeNull()
    expect(rfqTrack({ ...base, status: 'withdrawn' })).toBeNull()
  })
})
