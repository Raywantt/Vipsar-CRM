import { describe, it, expect, vi } from 'vitest'

vi.mock('./supabaseClient', () => ({ supabase: {} }))

const { countedAccompaniedRow } = await import('./accompaniedQueries')
const { computeActivityActuals } = await import('../components/TargetsVsActualsCard')

const row = {
  id: 8, activity_type: 'architect_meeting', created_at: '2026-08-10T07:00:00',
  accompanied_by: 2, employee_id: 1, employee_name: 'Rajan', lead_id: null, party_id: 50,
  party_name: 'Ar. Mehta', lead_party_name: null, site_nickname: null, site_locality: null, site_house_no: null,
}

describe('countedAccompaniedRow', () => {
  const counted = countedAccompaniedRow(row, new Map([[2, 'Preeti']]), new Map([[50, 'architect']]))

  it('is credited to the colleague, under an id the logger\'s row cannot collide with', () => {
    expect(counted.employee_id).toBe(2)
    expect(counted.employees).toEqual({ name: 'Preeti' })
    expect(counted.withName).toBe('Rajan')
    expect(counted.id).toBe('acc8')
    expect(counted.parties).toEqual({ id: 50, name: 'Ar. Mehta', party_type: 'architect' })
  })

  it('moves the colleague\'s target actual', () => {
    expect(computeActivityActuals([counted], true).get(2).architect_meeting).toBe(1)
  })
})
