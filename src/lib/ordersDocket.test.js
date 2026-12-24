import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { SHIPPING_OPTIONS, docketError, docketInitialValues, docketPhase, docketSummary } from './docket'
import { DOCKET_PHASES, ORDER_STAGES, docketPhaseOf, filterOrders, orderStagesFor, postSalesRows, productionRows, sortProductionRows } from './ordersBoard'
import { orderNextStep } from './orders'
import { canMakeDocket, canSeeDocketQueue } from './roles'
import { isTabRoute } from './tabRoutes'

const good = { shipping: 'ttc', colours: ['NATURAL WHITE'], totalWindows: '6', msUsed: true, submerge: '0', madeIt: true }

describe('docketError', () => {
  it('accepts a full docket, with 0 submerge windows', () => {
    expect(docketError(good)).toBeNull()
  })
  it('asks for each answer in turn', () => {
    expect(docketError({ ...good, shipping: null })).toMatch(/shipping/i)
    expect(docketError({ ...good, shipping: 'air' })).toMatch(/shipping/i)
    expect(docketError({ ...good, colours: [] })).toMatch(/at least one colour/i)
    expect(docketError({ ...good, colours: null })).toMatch(/at least one colour/i)
    expect(docketError({ ...good, totalWindows: '0' })).toMatch(/total number of windows/i)
    expect(docketError({ ...good, totalWindows: '' })).toMatch(/total number of windows/i)
    expect(docketError({ ...good, msUsed: null })).toMatch(/MS/)
    expect(docketError({ ...good, submerge: '' })).toMatch(/submerge/i)
  })
  it('takes several colours', () => {
    expect(docketError({ ...good, colours: ['DUSK GREY', 'SHINE GREY'] })).toBeNull()
  })
  it("won't take more submerge windows than windows", () => {
    expect(docketError({ ...good, submerge: '7' })).toMatch(/more than the total/i)
    expect(docketError({ ...good, submerge: '6' })).toBeNull()
  })
  it('needs the tick to make one, not to correct one', () => {
    expect(docketError({ ...good, madeIt: false })).toMatch(/tick/i)
    expect(docketError({ ...good, madeIt: false }, { requireTick: false })).toBeNull()
  })
  it('offers exactly TTC and Quick Ship', () => {
    expect(SHIPPING_OPTIONS.map((o) => o.value)).toEqual(['ttc', 'quick_ship'])
  })
})

describe('docketInitialValues', () => {
  it('starts from the measured window count, nothing else', () => {
    expect(docketInitialValues({ measuredWindows: 8 })).toMatchObject({ totalWindows: '8', shipping: null, colours: [], msUsed: null, submerge: '', madeIt: false })
  })
  it("starts from a saved docket's own values when correcting", () => {
    const d = { shipping_type: 'quick_ship', colours: ['DUSK GREY', 'SHINE GREY'], total_windows: 5, ms_used: false, submerge_windows: 2 }
    expect(docketInitialValues({ docket: d, measuredWindows: 9 })).toMatchObject({ shipping: 'quick_ship', colours: ['DUSK GREY', 'SHINE GREY'], totalWindows: '5', msUsed: false, submerge: '2' })
  })
})

describe('docket summary and phase', () => {
  it('reads as one line', () => {
    expect(docketSummary({ shipping_type: 'ttc', colours: ['NATURAL WHITE'], total_windows: 6 })).toBe('TTC · NATURAL WHITE · 6 windows')
    expect(docketSummary({ shipping_type: 'quick_ship', colours: ['DUSK GREY', 'SHINE GREY'], total_windows: 1 })).toBe('Quick Ship · DUSK GREY, SHINE GREY · 1 window')
  })
  it('waits once measured and is made once saved', () => {
    expect(docketPhase({})).toBeNull()
    expect(docketPhase({ measurement: { id: 1 } })).toBe('waiting')
    expect(docketPhase({ measurement: { id: 1 }, docket: { id: 2 } })).toBe('made')
  })
})

describe('the Production tab', () => {
  const rows = [
    { order_id: 1, lead_id: 1, visits: [], measurement: null, docket: null },
    { order_id: 2, lead_id: 2, visits: [], measurement: { recorded_at: '2026-12-10T10:00:00Z', windows: 4 }, docket: null },
    { order_id: 3, lead_id: 3, visits: [], measurement: { recorded_at: '2026-12-08T10:00:00Z', windows: 5 }, docket: null },
    { order_id: 4, lead_id: 4, visits: [], measurement: { recorded_at: '2026-12-01T10:00:00Z', windows: 6 }, docket: { made_at: '2026-12-12T10:00:00Z', shipping_type: 'ttc', colours: ['NATURAL WHITE'], total_windows: 6 } },
  ]
  it('is a stage after post-sales, hidden from the accountant', () => {
    expect(ORDER_STAGES.map((s) => s.key)).toEqual(['post_sales', 'production'])
    expect(orderStagesFor('accountant').map((s) => s.key)).toEqual(['post_sales'])
    expect(orderStagesFor('owner').map((s) => s.key)).toEqual(['post_sales', 'production'])
  })
  it('lists only the orders that are measured', () => {
    expect(productionRows(rows).map((r) => r.order_id)).toEqual([2, 3, 4])
  })
  it('takes a measured order off the post-sales tab, so it is in one tab only', () => {
    const post = postSalesRows(rows).map((r) => r.order_id)
    const prod = productionRows(rows).map((r) => r.order_id)
    expect(post).toEqual([1])
    expect(post.filter((id) => prod.includes(id))).toEqual([])
    expect([...post, ...prod].sort()).toEqual(rows.map((r) => r.order_id).sort())
  })
  it('puts the waiting ones first, longest-measured first, then the made ones', () => {
    expect(sortProductionRows(productionRows(rows)).map((r) => r.order_id)).toEqual([3, 2, 4])
  })
  it('filters by docket phase', () => {
    const made = filterOrders(productionRows(rows), { phase: 'made', phaseOf: docketPhaseOf })
    expect(made.map((r) => r.order_id)).toEqual([4])
    expect(DOCKET_PHASES.map((p) => p.key)).toEqual(['waiting', 'made'])
  })
})

describe('the next step line', () => {
  const NOW = new Date('2026-12-20T10:00:00')
  const base = {
    booking_recorded_at: '2026-12-01T10:00:00Z',
    joinery_details_received_at: '2026-12-02T10:00:00Z',
    design_sheet_received_at: '2026-12-02T10:00:00Z',
    order_visits: [{ id: 1, visit_no: 1, status: 'done', kind: 'initial', done_on: '2026-12-10', ready_for_measurement: true }],
    measurement: { id: 1 },
  }
  it('says the docket is next on the board, and made when it is', () => {
    expect(orderNextStep({ ...base, docket: null }, NOW).text).toBe('Waiting for the production docket')
    expect(orderNextStep({ ...base, docket: { id: 1 } }, NOW).text).toBe('Production docket made')
    expect(orderNextStep(base, NOW).text).toBe('Final measurement done')
  })
})

describe('who sees what', () => {
  it('gives the Docket required screen to the Production Executive alone', () => {
    expect(canSeeDocketQueue('production_executive')).toBe(true)
    for (const r of ['owner', 'estimation_executive', 'accountant', 'sales_executive', 'sales_coordinator', 'sales_manager', 'business_development_manager']) {
      expect(canSeeDocketQueue(r)).toBe(false)
    }
  })
  it('lets the Production Executive and the owner make or correct one', () => {
    expect(canMakeDocket('production_executive')).toBe(true)
    expect(canMakeDocket('owner')).toBe(true)
    expect(canMakeDocket('estimation_executive')).toBe(false)
    expect(canMakeDocket('sales_coordinator')).toBe(false)
  })
  it('makes the Docket required screen her tab', () => {
    expect(isTabRoute('/dockets', 'production_executive')).toBe(true)
    expect(isTabRoute('/dockets', 'owner')).toBe(false)
  })
})

describe('the migration', () => {
  const sql = readFileSync(new URL('../../Schema/migration_production_docket.sql', import.meta.url), 'utf8')
  const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
  it('seeds the owner\'s four colours and stores a list', () => {
    for (const c of ['AUTUMN BROWN', 'DUSK GREY', 'NATURAL WHITE', 'SHINE GREY']) expect(code).toContain(`'${c}'`)
    expect(code).toMatch(/colours\s+TEXT\[\] NOT NULL CHECK \(cardinality\(colours\) > 0\)/)
  })
  it('allows exactly the two shippings the app offers', () => {
    expect(code).toMatch(/shipping_type\s+TEXT NOT NULL CHECK \(shipping_type IN \('ttc','quick_ship'\)\)/)
  })
  it('lets only the Production Executive and the owner write', () => {
    expect(code.match(/NOT IN \('production_executive', 'owner'\)/g)).toHaveLength(2)
  })
  it('adds both alert kinds and both events', () => {
    for (const k of ["'order_measured'", "'order_docket_made'", "'docket_made'", "'docket_corrected'"]) expect(code).toContain(k)
  })
  it('keeps every earlier alert kind', () => {
    for (const k of ['lead_assigned', 'lixil_lead_created', 'bdm_pool_lead', 'bdm_pool_nudge', 'bdm_lead_assigned', 'bdm_lead_won', 'bdm_lead_lost', 'rfq_new', 'rfq_approved', 'rfq_sent_back', 'rfq_bounced', 'rfq_quote_ready', 'order_won', 'order_docs_due', 'order_visit_set']) {
      expect(code).toContain(`'${k}'`)
    }
  })
})
