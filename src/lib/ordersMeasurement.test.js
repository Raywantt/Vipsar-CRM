import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { daysFromFirstVisit, measurementError } from './orders'
import { orderPhase, progressMarks, ORDER_PHASES } from './ordersBoard'

const SQL = readFileSync(resolve(process.cwd(), 'Schema/migration_final_measurement.sql'), 'utf8')

const visit = (over) => ({ id: over.visit_no, status: 'done', planned_for: '2026-12-01', ...over })
const booked = {
  booking_recorded_at: '2026-12-20T12:00:00Z',
  joinery_details_received_at: '2026-12-20T13:00:00Z',
  design_sheet_received_at: '2026-12-20T14:00:00Z',
}
const measurement = { id: 1, measured_on: '2026-12-22', windows: 6, frost_glass: true, exhaust_cut: false }

describe('measurementError — the database’s rules, before asking it', () => {
  const ok = { measuredOn: '2026-12-22', engineerId: 1, windows: '6', frost: true, exhaust: false }
  const err = (over) => measurementError({ ...ok, ...over }, '2026-12-23')
  it('accepts a full answer, with or without remarks', () => {
    expect(err({})).toBeNull()
    expect(err({ frost: false, exhaust: true, remarks: 'east wall' })).toBeNull()
  })
  it('asks for each answer in turn, in the database’s own words', () => {
    expect(err({ measuredOn: '2026-12-24' })).toMatch(/today or earlier/)
    expect(err({ engineerId: null })).toMatch(/who measured/)
    expect(err({ windows: '' })).toMatch(/number of windows/)
    expect(err({ windows: '0' })).toMatch(/number of windows/)
    expect(err({ windows: '2.5' })).toMatch(/number of windows/)
    expect(err({ frost: null })).toMatch(/frost glass/)
    expect(err({ exhaust: null })).toMatch(/exhaust cut/)
    for (const w of ['Enter the number of windows', 'Say whether the site needs frost glass', 'Say whether the site needs an exhaust cut']) {
      expect(SQL).toContain(w)
    }
  })
})

describe('days from the first visit', () => {
  it('counts from the first visit made to the measurement', () => {
    const order = {
      measurement,
      order_visits: [visit({ visit_no: 2, done_on: '2026-12-20' }), visit({ visit_no: 1, done_on: '2026-12-10' })],
    }
    expect(daysFromFirstVisit(order)).toBe(12)
  })
  it('is null until there is a measurement and a visit', () => {
    expect(daysFromFirstVisit({ order_visits: [visit({ visit_no: 1, done_on: '2026-12-10' })] })).toBeNull()
    expect(daysFromFirstVisit({ measurement })).toBeNull()
  })
})

describe('the Orders screen, with a measurement', () => {
  const ready = visit({ visit_no: 1, done_on: '2026-12-10', ready_for_measurement: true })
  const row = (over) => ({ order_id: 1, ...booked, visits: [ready], ...over })
  it('is Ready to measure until recorded, then Measured', () => {
    expect(orderPhase(row({}))).toBe('measure')
    expect(orderPhase(row({ measurement }))).toBe('measured')
    expect(ORDER_PHASES.map((p) => p.key)).toContain('measured')
  })
  it('marks the measurement step done only once it is recorded', () => {
    const state = (r) => progressMarks(r).find((m) => m.key === 'measure').state
    expect(state(row({}))).toBe('current')
    expect(state(row({ measurement }))).toBe('done')
  })
})

describe('migration_final_measurement.sql', () => {
  it('records once, for the order’s handler, after a visit found the site ready', () => {
    expect(SQL).toContain('order_handler_ok(o.lead_id)')
    expect(SQL).toContain('order_id          INTEGER NOT NULL UNIQUE')
    expect(SQL).toContain('ready_for_measurement')
    expect(SQL).toContain("v.status = 'planned'")
  })
  it('keeps no square footage, approval or submitted dates', () => {
    const code = SQL.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').toLowerCase()
    for (const w of ['sq_ft', 'approval', 'approved', 'submitted']) expect(code).not.toContain(w)
  })
  it('hides the measurement from the accountant, like the visits', () => {
    expect(SQL).toMatch(/CASE WHEN me\.role <> 'accountant' THEN\s+\(SELECT jsonb_build_object\(/)
  })
})
