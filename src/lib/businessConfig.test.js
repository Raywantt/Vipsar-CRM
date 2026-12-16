import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'

// The lists are fixed when the app loads, so each case loads them afresh.
async function load(business) {
  vi.resetModules()
  vi.stubGlobal('sessionStorage', { getItem: () => business, setItem() {}, removeItem() {} })
  return {
    ...(await import('./leadStageOptions')),
    ...(await import('./sourceTypeOptions')),
    ...(await import('./activityTypes')),
    ...(await import('./targetMetrics')),
    ...(await import('./leadSources')),
    ...(await import('./teamReport')),
    ...(await import('./roles')),
    ...(await import('./meetingBucket')),
  }
}

afterEach(() => vi.unstubAllGlobals())

const sql = readFileSync('Schema/migration_seaform_live.sql', 'utf8')

describe('Seaform', () => {
  it('uses the stages and sources the database allows', async () => {
    const s = await load('seaform')
    const funnel = s.LEAD_STAGE_OPTIONS.filter((x) => !['on_hold', 'won', 'lost'].includes(x))
    expect(sql).toContain(`ARRAY[${funnel.map((x) => `'${x}'`).join(',')}]`)
    for (const { value } of s.SOURCE_TYPE_OPTIONS) expect(sql).toContain(`'${value}'`)
    expect(s.SOURCE_TYPE_OPTIONS.map((o) => o.value)).not.toContain('lixil')
    expect(s.LEAD_STAGE_OPTIONS.every((x) => s.stageLabel(x) !== x)).toBe(true)
  })

  it('has no RFQ desk anywhere', async () => {
    const s = await load('seaform')
    expect(s.LOGGABLE_ACTIVITY_TYPES.map((t) => t.value)).not.toContain('rfq_raised')
    expect(s.METRIC_OPTIONS.every((m) => m.value && m.value !== 'rfq_raised')).toBe(true)
    expect(s.REPORT_MEASURES.map((m) => m.group)).not.toContain('rfqs')
    expect(s.canSeeRfqDesk('owner')).toBe(false)
  })

  it('lets whoever works a lead record its quote', async () => {
    const s = await load('seaform')
    expect(s.canSetQuoteValue('sales_executive')).toBe(true)
    expect(s.canSetQuoteValue('production_executive')).toBe(false)
  })

  it('counts a meeting as old from Design review onwards', async () => {
    const s = await load('seaform')
    expect(s.meetingTypeForStage('design_development')).toBe(s.NEW_MEETING)
    expect(s.meetingTypeForStage('design_review')).toBe(s.OLD_MEETING)
  })
})

describe('Tostem', () => {
  it('keeps its own lists', async () => {
    const s = await load('tostem')
    expect(s.LEAD_STAGE_OPTIONS[0]).toBe('calling')
    expect(s.SOURCE_TYPE_OPTIONS.map((o) => o.value)).toContain('lixil')
    expect(s.LOGGABLE_ACTIVITY_TYPES.map((t) => t.value)).toContain('rfq_raised')
    expect(s.canSetQuoteValue('sales_executive')).toBe(false)
  })
})
