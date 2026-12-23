import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  CIVIL_READY_OPTIONS,
  journeySteps,
  lastDoneVisit,
  orderNextStep,
  plannedVisit,
  visitList,
  visitRecordError,
} from './orders'
import { SITE_STAGE_OPTIONS } from './siteStageOptions'

const SQL = readFileSync(resolve(process.cwd(), 'Schema/migration_post_sales_step3.sql'), 'utf8')
const NOW = new Date(2026, 11, 21, 9, 0)

const gate = {
  booking_recorded_at: '2026-12-20T12:00:00Z',
  joinery_details_received_at: '2026-12-20T13:00:00Z',
  design_sheet_received_at: '2026-12-20T14:00:00Z',
}
const visit = (over) => ({ id: over.visit_no, status: 'done', planned_for: '2026-12-01', ...over })

describe('the closed lists match the database', () => {
  it('site stage found is the CRM site stage list', () => {
    const check = SQL.match(/order_visits_stage_check\s*\n\s*CHECK \(([\s\S]*?)\);/)[1]
    const allowed = [...check.matchAll(/'([^']+)'/g)].map((m) => m[1])
    expect(allowed).toEqual(SITE_STAGE_OPTIONS)
  })
  it('civil ready is yes / partial / no', () => {
    const check = SQL.match(/order_visits_civil_check\s*\n\s*CHECK \(([\s\S]*?)\);/)[1]
    const allowed = [...check.matchAll(/'([^']+)'/g)].map((m) => m[1])
    expect(allowed).toEqual(CIVIL_READY_OPTIONS.map((o) => o.value))
  })
})

describe('the visit list', () => {
  const order = {
    order_visits: [
      visit({ visit_no: 2, status: 'planned', planned_for: '2026-12-28' }),
      visit({ visit_no: 1, done_on: '2026-12-10' }),
      visit({ visit_no: 3, status: 'cancelled' }),
    ],
  }
  it('is in visit order without cancelled ones', () => {
    expect(visitList(order).map((v) => v.visit_no)).toEqual([1, 2])
    expect(plannedVisit(order).visit_no).toBe(2)
    expect(lastDoneVisit(order).visit_no).toBe(1)
  })
  it('the latest visit is by day, then by number', () => {
    const o = {
      order_visits: [visit({ visit_no: 1, done_on: '2026-12-12' }), visit({ visit_no: 2, done_on: '2026-12-10' })],
    }
    expect(lastDoneVisit(o).visit_no).toBe(1)
  })
})

describe('orderNextStep', () => {
  it('waits for the booking amount and documents', () => {
    expect(orderNextStep({}, NOW)).toMatchObject({ key: 'gate', text: 'Waiting for the booking amount and the two documents' })
    expect(orderNextStep({ ...gate, booking_recorded_at: null }, NOW).text).toBe('Waiting for the booking amount')
    expect(orderNextStep({ ...gate, design_sheet_received_at: null }, NOW).text).toBe('Collect the Design Sheet from the sales exec')
    expect(orderNextStep({ ...gate, booking_recorded_at: null, design_sheet_received_at: null }, NOW).text).toBe(
      'Waiting for the booking amount and the Design Sheet'
    )
  })
  it('then the first visit', () => {
    expect(orderNextStep(gate, NOW).key).toBe('first_visit')
  })
  it('a planned visit: ahead, today, overdue', () => {
    const at = (planned_for) => orderNextStep({ ...gate, order_visits: [visit({ visit_no: 1, status: 'planned', planned_for })] }, NOW)
    expect(at('2026-12-28')).toMatchObject({ key: 'planned', text: 'Visit 1 on Mon 28 Dec' })
    expect(at('2026-12-22')).toMatchObject({ key: 'planned', text: 'Visit 1 is tomorrow · Tue 22 Dec' })
    expect(at('2026-12-21')).toMatchObject({ key: 'record', text: 'Visit 1 is today' })
    expect(at('2026-12-20')).toMatchObject({ key: 'record', text: 'Record what happened on visit 1' })
  })
  it('after a visit: next one to be set, or ready to measure', () => {
    const after = (over) => orderNextStep({ ...gate, order_visits: [visit({ visit_no: 1, done_on: '2026-12-10', ...over })] }, NOW)
    expect(after({ ready_for_measurement: false })).toMatchObject({ key: 'next', text: 'Next visit to be set' })
    expect(after({ ready_for_measurement: true })).toMatchObject({ key: 'measure' })
    expect(orderNextStep({ ...gate, measurement: { id: 1 }, order_visits: [visit({ visit_no: 1, done_on: '2026-12-10', ready_for_measurement: true })] }, NOW)).toMatchObject({ key: 'measured', text: 'Final measurement done' })
  })
})

describe('journeySteps', () => {
  const states = (o) => journeySteps(o).map((s) => s.state)
  it('booking and documents run side by side', () => {
    expect(states({})).toEqual(['current', 'current', 'todo', 'todo'])
    expect(states(gate)).toEqual(['done', 'done', 'current', 'todo'])
  })
  it('ready for measurement closes the visits', () => {
    const o = { ...gate, order_visits: [visit({ visit_no: 1, done_on: '2026-12-10', ready_for_measurement: true })] }
    // The site is ready; the measurement itself is the step still to do.
    expect(states(o)).toEqual(['done', 'done', 'done', 'current'])
    expect(states({ ...o, measurement: { id: 1 } })).toEqual(['done', 'done', 'done', 'done'])
    const again = { ...o, order_visits: [...o.order_visits, visit({ visit_no: 2, status: 'planned' })] }
    expect(states(again)).toEqual(['done', 'done', 'current', 'todo'])
  })
})

describe('visitRecordError — the database’s rules, before asking it', () => {
  const ok = { doneOn: '2026-12-21', engineerId: 1, siteStage: 'Plaster', civilReady: 'yes', ready: true }
  const err = (over) => visitRecordError({ ...ok, ...over }, '2026-12-21')
  it('accepts a ready visit', () => expect(err({})).toBeNull())
  it('asks for each fact', () => {
    expect(err({ doneOn: '2026-12-22' })).toMatch(/today or earlier/)
    expect(err({ engineerId: null })).toMatch(/site engineer/)
    expect(err({ siteStage: '' })).toMatch(/site stage/)
    expect(err({ civilReady: null })).toMatch(/civil work/)
    expect(err({ ready: null })).toMatch(/final measurement/)
  })
  it('a site that isn’t ready may leave the next visit empty, but not half of it', () => {
    expect(err({ ready: false })).toBeNull()
    expect(err({ ready: false, nextDate: '2026-12-28', nextEngineerId: 2 })).toBeNull()
    expect(err({ ready: false, nextDate: '2026-12-28' })).toMatch(/next visit/)
    expect(err({ ready: false, nextEngineerId: 2 })).toMatch(/next visit/)
    expect(err({ ready: false, nextDate: '2026-12-20', nextEngineerId: 2 })).toMatch(/next visit/)
  })
})
