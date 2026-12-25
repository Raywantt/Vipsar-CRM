import {
  ORDER_DOCUMENTS,
  documentReceivedAt,
  journeySteps,
  lastDoneVisit,
  orderLeadName,
  orderNextStep,
  orderSiteAddress,
  plannedVisit,
  visitGateMissing,
} from './orders'
import { territoryLabel } from './territoryOptions'
import { docketPhase } from './docket'

// The one Orders screen (POST-SALES.md section 7, P28-P31): the rules behind its
// stage toggle and its table. Pure — the rows are orders_board()'s
// (Schema/migration_orders_board.sql), one shape for every role; the database
// decides which orders and which fields each role gets.

// The toggle across the top. Only stages that exist are listed — the owner will
// give the official steps of operations, glass procurement and installation
// later, and each joins this list when it is built (P28).
export const ORDER_STAGES = [
  { key: 'post_sales', label: 'Post-sales & measurement' },
  // The production docket (owner, 2026-12-24): after the final measurement.
  { key: 'production', label: 'Production' },
]

// The stages the toggle offers a role. Every role that has the screen sees
// every built stage, except the accountant, who is told nothing past the
// booking amount (P14) — the database sends her no measurement or docket.
export function orderStagesFor(role) {
  return role === 'accountant' ? ORDER_STAGES.filter((s) => s.key !== 'production') : ORDER_STAGES
}

// The Production tab: the orders whose final measurement is in (the docket is
// the next step), and where each stands on it.
export const DOCKET_PHASES = [
  { key: 'waiting', label: 'Docket pending' },
  { key: 'made', label: 'Docket completed' },
]

export function productionRows(rows = []) {
  return rows.filter((r) => docketPhase(boardOrder(r)) != null)
}

// The Post-sales & measurement tab: the orders still on their way to the final
// measurement. Once it is saved the order moves to Production and leaves this tab
// (owner, 2026-12-24). The accountant's rows carry no measurement, so they stay.
export function postSalesRows(rows = []) {
  return rows.filter((r) => docketPhase(boardOrder(r)) == null)
}

export function docketPhaseOf(row) {
  return docketPhase(boardOrder(row))
}

// Waiting first, the longest-measured first; then the made ones, newest first.
export function sortProductionRows(rows = []) {
  const at = (r) => new Date(r.measurement?.recorded_at ?? 0).getTime()
  const madeAt = (r) => new Date(r.docket?.made_at ?? 0).getTime()
  return [...rows].sort((a, b) => {
    const pa = docketPhaseOf(a)
    const pb = docketPhaseOf(b)
    if (pa !== pb) return pa === 'waiting' ? -1 : 1
    if (pa === 'made') return madeAt(b) - madeAt(a) || b.order_id - a.order_id
    return at(a) - at(b) || a.order_id - b.order_id
  })
}

// A board row as the "After the win" section reads an order: the lead page's
// own shape (nested names, order_visits), plus the row's own fields, so one
// component draws it from either place (P30).
export function boardOrder(row) {
  if (!row) return null
  return {
    ...row,
    id: row.order_id,
    order_visits: row.visits ?? [],
    joinery_by: row.joinery_by_name ? { name: row.joinery_by_name } : null,
    design_by: row.design_by_name ? { name: row.design_by_name } : null,
  }
}

// The accountant gets the order's details and token only (P14): no documents,
// no visits. The database sends `visits: null` to say so.
export function isBookingOnly(row) {
  return row?.visits == null
}

// Where an order stands, for the Step filter. The first four follow the
// journey; 'booked' is the accountant's second state.
export const ORDER_PHASES = [
  { key: 'waiting', label: 'Waiting' },
  { key: 'ready', label: 'Ready for first visit' },
  { key: 'visits', label: 'Site visits' },
  { key: 'measure', label: 'Ready to measure' },
  { key: 'measured', label: 'Measured' },
  { key: 'booked', label: 'Booked' },
]

export function orderPhase(row) {
  if (isBookingOnly(row)) return row?.booking_recorded_at ? 'booked' : 'waiting'
  const order = boardOrder(row)
  if (plannedVisit(order)) return 'visits'
  const last = lastDoneVisit(order)
  if (last) return last.ready_for_measurement ? (order.measurement ? 'measured' : 'measure') : 'visits'
  return visitGateMissing(order).length === 0 ? 'ready' : 'waiting'
}

export function phaseLabel(key) {
  return ORDER_PHASES.find((p) => p.key === key)?.label ?? key
}

// The "current step" cell: what happens next, in the words "After the win"
// uses. The accountant's is only about the token.
export function currentStepText(row) {
  if (isBookingOnly(row)) return row?.booking_recorded_at ? 'Booked' : 'Record the booking amount'
  return orderNextStep(boardOrder(row)).text
}

// The "progress so far" cell: one small mark per step, with a few words. The
// accountant sees the booking mark alone.
export function progressMarks(row) {
  if (isBookingOnly(row)) {
    const booked = Boolean(row?.booking_recorded_at)
    return [{ key: 'booking', label: 'Booking amount', state: booked ? 'done' : 'current', detail: null }]
  }
  const order = boardOrder(row)
  const docs = ORDER_DOCUMENTS.filter((d) => documentReceivedAt(order, d.key)).length
  const visits = order.order_visits.filter((v) => v.status === 'done').length
  const planned = plannedVisit(order)
  const detail = {
    booking: null,
    documents: `${docs} of ${ORDER_DOCUMENTS.length}`,
    visits: visits || planned ? `${visits} done${planned ? ', 1 planned' : ''}` : null,
    measure: null,
  }
  return journeySteps(order).map((s) => ({ key: s.key, label: s.label, state: s.state, detail: detail[s.key] }))
}

// What the search box looks through: the client, their number (when the role
// gets it), the site's address, the salesperson, the office, and the lead id.
export function searchText(row) {
  return [
    orderLeadName(row),
    row?.party_name,
    row?.party_mobile,
    orderSiteAddress(row),
    row?.owner_name,
    row?.office_territory ? territoryLabel(row.office_territory) : null,
    `#${row?.lead_id}`,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

// Filter by the search text, the step, the salesperson (id) and the office.
// Each empty filter lets everything through.
export function filterOrders(rows = [], { search = '', phase = '', owner = '', office = '', phaseOf = orderPhase } = {}) {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter((r) => {
    if (phase && phaseOf(r) !== phase) return false
    if (owner && String(r.owner_employee_id ?? '') !== String(owner)) return false
    if (office && (r.office_territory ?? '') !== office) return false
    if (words.length) {
      const hay = searchText(r)
      if (!words.every((w) => hay.includes(w))) return false
    }
    return true
  })
}

const PHASE_RANK = Object.fromEntries(ORDER_PHASES.map((p, i) => [p.key, i]))
const time = (v) => (v ? new Date(v).getTime() : 0)

// Waiting first (the ones to chase), then the journey in order; inside a step
// the longest since the win first. Booked (the accountant's finished ones) last,
// newest first.
export function sortOrders(rows = []) {
  return [...rows].sort((a, b) => {
    const pa = orderPhase(a)
    const pb = orderPhase(b)
    if (pa !== pb) return PHASE_RANK[pa] - PHASE_RANK[pb]
    if (pa === 'booked') return time(b.booking_recorded_at) - time(a.booking_recorded_at) || b.order_id - a.order_id
    return time(a.won_at) - time(b.won_at) || a.order_id - b.order_id
  })
}

// The choices the filters offer: only what the rows hold, so a filter never
// lists something that returns nothing.
export function ownerOptions(rows = []) {
  const seen = new Map()
  for (const r of rows) if (r.owner_employee_id != null) seen.set(String(r.owner_employee_id), r.owner_name ?? `#${r.owner_employee_id}`)
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
}

export function officeOptions(rows = []) {
  const seen = new Set()
  for (const r of rows) if (r.office_territory) seen.add(r.office_territory)
  return [...seen].map((value) => ({ value, label: territoryLabel(value) })).sort((a, b) => a.label.localeCompare(b.label))
}

export function phaseOptions(rows = []) {
  const present = new Set(rows.map(orderPhase))
  return ORDER_PHASES.filter((p) => present.has(p.key))
}

// How many orders sit in each step, for the strip above the table.
export function phaseCounts(rows = []) {
  const counts = Object.fromEntries(ORDER_PHASES.map((p) => [p.key, 0]))
  for (const r of rows) counts[orderPhase(r)] += 1
  return counts
}

// Several people work one order in turn (the accountant records the token, the
// coordinator then sets the visit), often within a minute of each other. The app's
// usual 90 seconds of "fresh enough" would show the second person a screen that
// is missing the first one's step, so this small read asks again after 10.
export const BOARD_STALE_MS = 10_000
