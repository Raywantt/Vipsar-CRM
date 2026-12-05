import { describe, expect, it } from 'vitest'
import { PANEL_FUNNEL, dayMonth, dueChip, lastTouchDays, lastTouchLabel, panelTrack } from './logActivityPanel'

describe('panelTrack', () => {
  it('marks the stages before the current one done and the rest todo', () => {
    const t = panelTrack('quote_submission')
    expect(t.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'now', 'todo'])
    expect(t.position).toBe(5)
    expect(t.outcome).toBeNull()
    expect(PANEL_FUNNEL).toHaveLength(6)
  })

  it('treats a missing stage as calling', () => {
    expect(panelTrack(null).position).toBe(1)
  })

  it('on hold: shows where the lead was paused, from the newest funnel stage in history', () => {
    const t = panelTrack('on_hold', [{ stage: 'presentation' }, { stage: 'rfq' }, { stage: 'on_hold' }])
    expect(t.pausedAt).toBe('rfq')
    expect(t.position).toBe(4)
  })

  it('on hold with no history falls back to calling', () => {
    expect(panelTrack('on_hold', []).pausedAt).toBe('calling')
  })

  it('won / lost: every step done and no position', () => {
    for (const s of ['won', 'lost']) {
      const t = panelTrack(s)
      expect(t.outcome).toBe(s)
      expect(t.position).toBeNull()
      expect(t.steps.every((x) => x.state === 'done')).toBe(true)
    }
  })
})

describe('lastTouchDays / lastTouchLabel', () => {
  const now = new Date('2026-12-05T12:00:00Z').getTime()
  it('uses the newest stage change or activity', () => {
    const d = lastTouchDays(
      {
        lead: { created_at: '2026-11-01T00:00:00Z' },
        stageHistory: [{ changed_at: '2026-12-01T12:00:00Z' }],
        activities: [{ created_at: '2026-12-03T12:00:00Z' }],
      },
      now,
    )
    expect(d).toBe(2)
  })
  it('falls back to when the lead was made, else null', () => {
    expect(lastTouchDays({ lead: { created_at: '2026-12-04T12:00:00Z' } }, now)).toBe(1)
    expect(lastTouchDays({ lead: {} }, now)).toBeNull()
  })
  it('labels', () => {
    expect(lastTouchLabel(null)).toBe('—')
    expect(lastTouchLabel(0)).toBe('Today')
    expect(lastTouchLabel(3)).toBe('3d ago')
  })
})

describe('dueChip / dayMonth', () => {
  const today = '2026-12-05'
  it('missed, today, tomorrow, later, no date', () => {
    expect(dueChip('2026-12-04', today)).toEqual({ label: 'Missed', tone: 'bad' })
    expect(dueChip('2026-12-05', today)).toEqual({ label: 'Today', tone: 'tint' })
    expect(dueChip('2026-12-06', today)).toEqual({ label: 'Tomorrow', tone: 'tint' })
    expect(dueChip('2026-12-31', today).label).toBe(dayMonth('2026-12-31'))
    expect(dueChip(null, today)).toEqual({ label: 'No date', tone: 'tint' })
  })
  it('tomorrow across a month end', () => {
    expect(dueChip('2027-01-01', '2026-12-31').label).toBe('Tomorrow')
  })
  it('dayMonth reads the date as a local calendar date, without the year', () => {
    expect(dayMonth('2026-12-08')).toMatch(/^8 Dec$/)
    expect(dayMonth('2026-12-08T23:30:00Z')).toMatch(/^8 Dec$/)
    expect(dayMonth(null)).toBeNull()
  })
})
