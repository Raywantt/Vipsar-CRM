import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { describeOtherBusinessLeads } from './otherBusiness'

describe('describeOtherBusinessLeads', () => {
  it('says nothing when the client is not in the other business', () => {
    expect(describeOtherBusinessLeads([])).toBeNull()
    expect(describeOtherBusinessLeads(null)).toBeNull()
    expect(describeOtherBusinessLeads(undefined)).toBeNull()
  })

  it('names the other business, the stage and the owner', () => {
    const d = describeOtherBusinessLeads([
      { business: 'seaform', stage: 'design_review', owner_name: 'Gunjan', created_at: '2026-11-23T00:00:00' },
    ])
    expect(d.title).toBe('Also with Seaform')
    expect(d.lines).toHaveLength(1)
    expect(d.lines[0]).toMatchObject({ stage: 'Design review', owner: 'Gunjan' })
  })

  it('words a lead nobody owns yet, and keeps every lead', () => {
    const d = describeOtherBusinessLeads([
      { business: 'tostem', stage: 'won', owner_name: 'Vipul Sharma', created_at: '2026-06-15T00:00:00' },
      { business: 'tostem', stage: 'joinery_follow_up', owner_name: null, created_at: '2026-11-23T00:00:00' },
    ])
    expect(d.title).toBe('Also with Tostem')
    expect(d.lines.map((l) => [l.stage, l.owner])).toEqual([
      ['Won', 'Vipul Sharma'],
      ['Joinery follow up', 'not assigned yet'],
    ])
    expect(new Set(d.lines.map((l) => l.key)).size).toBe(2)
  })
})

describe('other_business_leads() in SQL', () => {
  const sql = readFileSync(new URL('../../Schema/migration_other_business_leads.sql', import.meta.url), 'utf8')

  it('hands back only the four fields the tag shows', () => {
    expect(sql).toMatch(/RETURNS TABLE \(\s*business\s+text,\s*stage\s+text,\s*owner_name\s+text,\s*created_at\s+timestamp\s*\)/)
  })

  it('matches only the lead\'s main party, never the architect or referrer', () => {
    expect(sql).toMatch(/p\.id = me\.party_id/)
    expect(sql).not.toMatch(/other_party_id|referred_by/)
  })

  it('is closed to signed-out callers and hides test accounts', () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION other_business_leads\(integer\) FROM PUBLIC, anon/)
    expect(sql).toMatch(/viewer_sees_test_data/)
  })
})
