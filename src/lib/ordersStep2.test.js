import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  ORDER_DOCUMENTS,
  visitGateMissing,
  visitDayLabel,
  isVisitOverdue,
  orderSiteAddress,
} from './orders'

const SQL = readFileSync(resolve(process.cwd(), 'Schema/migration_post_sales_step2.sql'), 'utf8')

const full = {
  order_id: 1,
  won_at: '2026-12-20T10:00:00Z',
  booking_recorded_at: '2026-12-20T12:00:00Z',
  joinery_details_received_at: '2026-12-20T13:00:00Z',
  design_sheet_received_at: '2026-12-20T14:00:00Z',
}

describe('ORDER_DOCUMENTS', () => {
  it('are the two keys order_tick_document() takes', () => {
    expect(ORDER_DOCUMENTS.map((d) => d.key)).toEqual(['joinery_details', 'design_sheet'])
    expect(SQL).toContain("p_document NOT IN ('joinery_details', 'design_sheet')")
  })
})

describe('visitGateMissing — P4, in the database’s words', () => {
  it('lists the booking amount and each missing document', () => {
    expect(visitGateMissing({})).toEqual(['the booking amount', 'the Planned Joinery Details', 'the Design Sheet'])
    expect(visitGateMissing({ ...full, design_sheet_received_at: null })).toEqual(['the Design Sheet'])
    expect(visitGateMissing(full)).toEqual([])
  })
  it('names the same three things the SQL refuses with', () => {
    for (const w of ['the booking amount', 'the Planned Joinery Details', 'the Design Sheet']) expect(SQL).toContain(w)
  })
})

describe('visit days — a DATE column read as a local day', () => {
  const now = new Date(2026, 11, 21, 9, 0)
  it('labels today, tomorrow and other days', () => {
    expect(visitDayLabel('2026-12-21', now)).toBe('Today · Mon 21 Dec')
    expect(visitDayLabel('2026-12-22', now)).toBe('Tomorrow · Tue 22 Dec')
    expect(visitDayLabel('2026-12-28', now)).toBe('Mon 28 Dec')
    expect(visitDayLabel('2027-01-04', now)).toBe('Mon 4 Jan 2027')
    expect(visitDayLabel(null, now)).toBe(null)
  })
  it('a planned visit is overdue only once its day has gone', () => {
    expect(isVisitOverdue({ visit_status: 'planned', visit_planned_for: '2026-12-21' }, now)).toBe(false)
    expect(isVisitOverdue({ visit_status: 'planned', visit_planned_for: '2026-12-20' }, now)).toBe(true)
    expect(isVisitOverdue({ visit_status: 'done', visit_planned_for: '2026-12-20' }, now)).toBe(false)
  })
})

describe('orderSiteAddress', () => {
  it('joins the parts there are, each once', () => {
    expect(orderSiteAddress({ site_house_no: '12', site_locality: 'Model Town', site_area: 'Model Town' })).toBe('12, Model Town')
    expect(orderSiteAddress({})).toBe(null)
  })
})

// The booking amount is hidden from the lead's people by COLUMN grants
// (STEP 11). A read that names a money column fails whole, so no table read
// in the app may ask for one.
describe('the money columns stay out of table reads', () => {
  it('the column grant leaves them out', () => {
    const grant = SQL.match(/GRANT SELECT \(([\s\S]*?)\)\s*ON orders TO authenticated/)
    expect(grant).not.toBeNull()
    for (const c of ['booking_amount', 'booking_mode', 'booking_note']) expect(grant[1]).not.toContain(c)
    for (const c of ['booking_recorded_at', 'joinery_details_received_at', 'design_sheet_received_at', 'lead_id', 'is_test', 'business'])
      expect(grant[1]).toContain(c)
  })
})
