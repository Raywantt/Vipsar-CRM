import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ORDER_STAGES,
  boardOrder,
  currentStepText,
  filterOrders,
  isBookingOnly,
  officeOptions,
  orderPhase,
  ownerOptions,
  phaseCounts,
  phaseOptions,
  progressMarks,
  searchText,
  sortOrders,
} from './ordersBoard'
import { canSeeOrdersBoard } from './roles'

const visit = (o) => ({ id: o.visit_no, kind: 'initial', status: 'planned', planned_for: '2030-01-05', ...o })

// A board row as orders_board() sends it to a role that gets everything.
function row(over = {}) {
  return {
    order_id: 1,
    lead_id: 100,
    won_at: '2026-12-01T05:00:00Z',
    party_name: 'Anil Kumar',
    party_mobile: '9876543210',
    site_locality: 'Model Town',
    office_territory: 'ludhiana',
    order_value: 500000,
    owner_employee_id: 7,
    owner_name: 'Ravi',
    booking_recorded_at: null,
    joinery_details_received_at: null,
    design_sheet_received_at: null,
    visits: [],
    can_open_lead: true,
    can_handle: false,
    ...over,
  }
}
const docsIn = { joinery_details_received_at: '2026-12-02T05:00:00Z', design_sheet_received_at: '2026-12-02T05:00:00Z' }
const booked = { booking_recorded_at: '2026-12-02T05:00:00Z' }

describe('stages', () => {
  it('lists only the stages that are built', () => {
    expect(ORDER_STAGES.map((s) => s.key)).toEqual(['post_sales', 'production'])
  })
})

describe('orderPhase', () => {
  it('waits until the booking amount and both documents are in', () => {
    expect(orderPhase(row())).toBe('waiting')
    expect(orderPhase(row({ ...booked }))).toBe('waiting')
    expect(orderPhase(row({ ...docsIn }))).toBe('waiting')
  })
  it('is ready for the first visit once all three are in', () => {
    expect(orderPhase(row({ ...booked, ...docsIn }))).toBe('ready')
  })
  it('is on site visits while one is planned or the site is not ready', () => {
    expect(orderPhase(row({ ...booked, ...docsIn, visits: [visit({ visit_no: 1 })] }))).toBe('visits')
    const notReady = visit({ visit_no: 1, status: 'done', done_on: '2026-12-10', ready_for_measurement: false })
    expect(orderPhase(row({ ...booked, ...docsIn, visits: [notReady] }))).toBe('visits')
  })
  it('is ready to measure when the last visit says so and none is planned', () => {
    const ready = visit({ visit_no: 1, status: 'done', done_on: '2026-12-10', ready_for_measurement: true })
    expect(orderPhase(row({ ...booked, ...docsIn, visits: [ready] }))).toBe('measure')
    expect(orderPhase(row({ ...booked, ...docsIn, visits: [ready, visit({ visit_no: 2 })] }))).toBe('visits')
  })
  it("ignores a cancelled visit", () => {
    const gone = visit({ visit_no: 1, status: 'cancelled' })
    expect(orderPhase(row({ ...booked, ...docsIn, visits: [gone] }))).toBe('ready')
  })
})

describe('the accountant (booking only)', () => {
  const acc = (over = {}) => row({ visits: null, party_mobile: null, joinery_details_received_at: null, ...over })
  it('is told by `visits: null`', () => {
    expect(isBookingOnly(acc())).toBe(true)
    expect(isBookingOnly(row())).toBe(false)
  })
  it('has two states: waiting and booked, whatever the documents', () => {
    expect(orderPhase(acc())).toBe('waiting')
    expect(orderPhase(acc({ ...booked }))).toBe('booked')
  })
  it('sees one mark and a step about the token only', () => {
    expect(progressMarks(acc())).toEqual([{ key: 'booking', label: 'Booking amount', state: 'current', detail: null }])
    expect(currentStepText(acc())).toBe('Record the booking amount')
    expect(currentStepText(acc({ ...booked }))).toBe('Booked')
  })
})

describe('progress and the current step', () => {
  it('says what is still out, in the words After the win uses', () => {
    expect(currentStepText(row())).toBe('Waiting for the booking amount and the two documents')
    expect(currentStepText(row({ ...booked }))).toBe('Collect the two documents from the sales exec')
    expect(currentStepText(row({ ...booked, ...docsIn }))).toBe('First site visit to be set')
  })
  it('counts documents and visits in the marks', () => {
    const marks = progressMarks(
      row({ ...booked, joinery_details_received_at: '2026-12-02T05:00:00Z', visits: [] })
    )
    expect(marks.find((m) => m.key === 'documents').detail).toBe('1 of 2')
    expect(marks.find((m) => m.key === 'booking').state).toBe('done')
    const done = visit({ visit_no: 1, status: 'done', done_on: '2026-12-10', ready_for_measurement: false })
    const m2 = progressMarks(row({ ...booked, ...docsIn, visits: [done, visit({ visit_no: 2 })] }))
    expect(m2.find((m) => m.key === 'visits').detail).toBe('1 done, 1 planned')
  })
})

describe('boardOrder', () => {
  it("gives the lead page's own shape", () => {
    const o = boardOrder(row({ visits: [visit({ visit_no: 1 })], joinery_by_name: 'sc' }))
    expect(o.id).toBe(1)
    expect(o.order_visits).toHaveLength(1)
    expect(o.joinery_by).toEqual({ name: 'sc' })
    expect(o.design_by).toBeNull()
  })
})

describe('search and filters', () => {
  const rows = [
    row({ order_id: 1, lead_id: 100, party_name: 'Anil Kumar', owner_employee_id: 7, owner_name: 'Ravi' }),
    row({ order_id: 2, lead_id: 101, party_name: 'Sunita Rani', owner_employee_id: 8, owner_name: 'Meena', office_territory: 'amritsar', site_locality: 'Lawrence Road', ...booked, ...docsIn }),
  ]
  it('finds by client, address, salesperson, office, mobile or lead number', () => {
    expect(filterOrders(rows, { search: 'sunita' }).map((r) => r.order_id)).toEqual([2])
    expect(filterOrders(rows, { search: 'lawrence' }).map((r) => r.order_id)).toEqual([2])
    expect(filterOrders(rows, { search: 'ravi' }).map((r) => r.order_id)).toEqual([1])
    expect(filterOrders(rows, { search: 'amritsar' }).map((r) => r.order_id)).toEqual([2])
    expect(filterOrders(rows, { search: '98765' }).map((r) => r.order_id)).toEqual([1, 2])
    expect(filterOrders(rows, { search: '#101' }).map((r) => r.order_id)).toEqual([2])
  })
  it('needs every word to match', () => {
    expect(filterOrders(rows, { search: 'anil model' }).map((r) => r.order_id)).toEqual([1])
    expect(filterOrders(rows, { search: 'anil lawrence' })).toEqual([])
  })
  it('filters by step, salesperson and office; empty filters let everything through', () => {
    expect(filterOrders(rows, {})).toHaveLength(2)
    expect(filterOrders(rows, { phase: 'ready' }).map((r) => r.order_id)).toEqual([2])
    expect(filterOrders(rows, { owner: '7' }).map((r) => r.order_id)).toEqual([1])
    expect(filterOrders(rows, { office: 'amritsar' }).map((r) => r.order_id)).toEqual([2])
  })
  it("does not search a number the role was not given", () => {
    expect(searchText(row({ party_mobile: null }))).not.toContain('9876')
  })
  it('offers only choices the rows hold', () => {
    expect(ownerOptions(rows).map((o) => o.name)).toEqual(['Meena', 'Ravi'])
    expect(officeOptions(rows).map((o) => o.label)).toEqual(['Amritsar', 'Ludhiana'])
    expect(phaseOptions(rows).map((p) => p.key)).toEqual(['waiting', 'ready'])
  })
  it('counts each step', () => {
    expect(phaseCounts(rows)).toMatchObject({ waiting: 1, ready: 1, visits: 0, measure: 0, booked: 0 })
  })
})

describe('sortOrders', () => {
  it('puts waiting first, the journey in order, the longest since the win first', () => {
    const rows = [
      row({ order_id: 3, ...booked, ...docsIn }),
      row({ order_id: 2, won_at: '2026-12-05T00:00:00Z' }),
      row({ order_id: 1, won_at: '2026-12-01T00:00:00Z' }),
    ]
    expect(sortOrders(rows).map((r) => r.order_id)).toEqual([1, 2, 3])
  })
})

describe('who has the screen', () => {
  it('is every role with a deal to follow or a job in it, and not the Production Executive', () => {
    for (const r of ['owner', 'accountant', 'sales_coordinator', 'sales_manager', 'sales_executive', 'business_development_manager', 'estimation_executive']) {
      expect(canSeeOrdersBoard(r)).toBe(true)
    }
    expect(canSeeOrdersBoard('production_executive')).toBe(false)
    expect(canSeeOrdersBoard(undefined)).toBe(false)
  })
})

// The SQL and the JS must agree on who is scoped how — pin the function's role
// list to the screen's, so a role added to one is not forgotten in the other.
describe('orders_board() in step with the screen', () => {
  const sql = readFileSync(new URL('../../Schema/migration_orders_board.sql', import.meta.url), 'utf8')
  it('names every role that has the screen, and none that does not', () => {
    for (const r of ['owner', 'accountant', 'sales_coordinator', 'sales_manager', 'sales_executive', 'business_development_manager', 'estimation_executive']) {
      expect(sql).toContain(`WHEN '${r}'`)
    }
    expect(sql).not.toContain("WHEN 'production_executive'")
  })
  it('hands the booking amount, mode and note to the accountant and owners only', () => {
    const money = sql.match(/CASE WHEN me\.role IN \('accountant', 'owner'\) THEN o\.booking_(amount|mode|note) END/g) ?? []
    expect(money).toHaveLength(3)
  })
  it('withholds the mobile, documents and visits from the accountant', () => {
    expect(sql).toContain("CASE WHEN me.role <> 'accountant' THEN p.mobile END")
    expect(sql).toContain("CASE WHEN me.role <> 'accountant' THEN o.joinery_details_received_at END")
  })
})
