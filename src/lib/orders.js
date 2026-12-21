// Post-sales Step 1 — the pure rules for an order (POST-SALES.md §4). No
// network calls: orderQueries.js reads, this shapes. The database is the real
// boundary (Schema/migration_post_sales.sql); everything here mirrors it so a
// screen can say the same thing before it asks.
import { leadDisplayName } from './leadName'
import { parseTimestamp } from './dbTime'

// How a token was paid (P2). The values are the SQL CHECK on
// orders.booking_mode and order_check_booking_input() — orders.test.js reads
// the migration file to keep the two in step. Order is the order a picker
// offers them in.
export const BOOKING_MODES = [
  { value: 'cash', label: 'Cash' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'upi', label: 'UPI' },
  { value: 'bank_transfer', label: 'Bank transfer' },
]

const MODE_LABELS = Object.fromEntries(BOOKING_MODES.map((m) => [m.value, m.label]))

export function bookingModeLabel(mode) {
  return MODE_LABELS[mode] ?? mode ?? '—'
}

// An order is BOOKED once its token is recorded — the moment it reaches the
// Estimation Executive (P6).
export function isBooked(order) {
  return order?.booking_recorded_at != null
}

// What's wrong with a token before it's sent, in the database's own words
// (order_check_booking_input). null when it's fine. `amount` may be the raw
// text of a field.
export function bookingInputError({ amount, mode } = {}) {
  const n = typeof amount === 'string' ? Number(amount.replace(/[,\s₹]/g, '')) : Number(amount)
  if (amount == null || amount === '' || !Number.isFinite(n) || n <= 0) {
    return 'Enter the booking amount (more than ₹0).'
  }
  if (!MODE_LABELS[mode]) return 'Pick how it was paid: cash, cheque, UPI or bank transfer.'
  return null
}

// The text of an amount field as the number the database takes, or null.
export function parseBookingAmount(amount) {
  if (amount == null || amount === '') return null
  const n = typeof amount === 'string' ? Number(amount.replace(/[,\s₹]/g, '')) : Number(amount)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
}

// The client's name for an accountant_orders() row, by the app's one naming
// rule (leadName.js) — the function returns exactly the fields that rule
// reads, so the accountant sees a lead named the way every other screen
// names it.
export function orderLeadName(row) {
  if (!row) return 'Lead'
  return leadDisplayName({
    id: row.lead_id,
    parties: row.party_name != null ? { name: row.party_name } : null,
    sites:
      row.site_nickname != null || row.site_locality != null || row.site_house_no != null
        ? { nickname: row.site_nickname, locality: row.site_locality, house_no: row.site_house_no }
        : null,
  })
}

function time(value) {
  const d = parseTimestamp(value)
  return d ? d.getTime() : 0
}

// The accountant's two lists from one read: orders still waiting for their
// token (longest waiting first — the one to chase), and booked ones (latest
// recorded first). Ties by id so the order is stable.
export function splitOrders(rows = []) {
  const waiting = []
  const booked = []
  for (const r of rows) (isBooked(r) ? booked : waiting).push(r)
  waiting.sort((a, b) => time(a.won_at) - time(b.won_at) || a.order_id - b.order_id)
  booked.sort((a, b) => time(b.booking_recorded_at) - time(a.booking_recorded_at) || b.order_id - a.order_id)
  return { waiting, booked }
}

// The accountant's summary strip (owner's pick, 2026-12-21: three figures):
// orders waiting for their token, orders booked this calendar month, and the
// rupees received this month — each by the moment the token was RECORDED
// (the CRM's own stamp), in the browser's month like every other "this
// month" here. A correction keeps the original recorded time, so it changes
// the amount but never moves an order between months.
export function ordersMonthStats(rows = [], now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime()
  let waiting = 0
  let bookedThisMonth = 0
  let receivedThisMonth = 0
  for (const r of rows) {
    if (!isBooked(r)) {
      waiting += 1
      continue
    }
    const t = time(r.booking_recorded_at)
    if (t >= start && t < end) {
      bookedThisMonth += 1
      receivedThisMonth += Number(r.booking_amount) || 0
    }
  }
  return { waiting, bookedThisMonth, receivedThisMonth }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "21 Dec" this year, "21 Dec 2025" before.
export function orderDay(value, now = new Date()) {
  const d = parseTimestamp(value)
  if (!d || Number.isNaN(d.getTime())) return null
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`
}

// "21 Dec, 4:12 pm" — when a token was recorded or corrected.
export function orderStamp(value, now = new Date()) {
  const d = parseTimestamp(value)
  if (!d || Number.isNaN(d.getTime())) return null
  const clock = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toLowerCase()
  return `${orderDay(value, now)}, ${clock}`
}

// "today", "yesterday", "3 days ago" — how long since the deal was won, by
// calendar day (a deal won at 11 pm is "yesterday" at 9 am).
export function daysAgoLabel(value, now = new Date()) {
  const d = parseTimestamp(value)
  if (!d || Number.isNaN(d.getTime())) return null
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const n = Math.round((day(now) - day(d)) / 86400000)
  if (n <= 0) return 'today'
  if (n === 1) return 'yesterday'
  return `${n} days ago`
}

// ---------------------------------------------------------------------------
// Post-sales Step 2 — the two documents and the first site visit
// (POST-SALES.md §6; Schema/migration_post_sales_step2.sql). The rows are
// coordinator_orders()'s.

// The two documents the exec hands to the coordinator (P3). `key` is the value
// order_tick_document() takes and the prefix of its two columns.
export const ORDER_DOCUMENTS = [
  { key: 'joinery_details', label: 'Planned Joinery Details' },
  { key: 'design_sheet', label: 'Design Sheet' },
]

export function documentReceivedAt(row, key) {
  return row?.[`${key}_received_at`] ?? null
}

export function documentReceivedBy(row, key) {
  return row?.[`${key}_received_by`] ?? null
}

// What still stands between an order and its first visit (P4), in the words
// order_set_first_visit() refuses with. [] when the visit can be set.
export function visitGateMissing(row) {
  const missing = []
  if (!row?.booking_recorded_at) missing.push('the booking amount')
  for (const d of ORDER_DOCUMENTS) if (!documentReceivedAt(row, d.key)) missing.push(`the ${d.label}`)
  return missing
}

export function hasFirstVisit(row) {
  return row?.visit_id != null && row?.visit_status !== 'cancelled'
}

// Where an order stands on the Won orders page (four lists, P25's organiser):
//   'waiting' — a document or the booking amount is still missing
//   'ready'   — everything's in; the first visit can be set
//   'visits'  — visits are under way: one is planned, or the site isn't ready
//   'measure' — the last visit found the site ready for final measurement
// Reads coordinator_orders()'s rows, including the ones it returned before
// Step 3 (no visit facts — a planned first visit is then "visits").
export function wonOrderStage(row) {
  if (plannedDayFor(row) != null) return 'visits'
  if ((row?.visits_done ?? 0) > 0 || (hasFirstVisit(row) && row.visit_status === 'done')) {
    return row.last_ready ? 'measure' : 'visits'
  }
  return visitGateMissing(row).length === 0 ? 'ready' : 'waiting'
}

// A DATE column ("2026-12-28") as a local day — never new Date(date), which
// reads it as UTC midnight (CLAUDE.md, Dates and timestamps).
function dayOf(date) {
  if (!date) return null
  const d = new Date(`${String(date).slice(0, 10)}T00:00:00`)
  return Number.isNaN(d.getTime()) ? null : d
}

// The page's four lists from one read. Waiting and ready: longest since the
// win first (the one to chase). Visits: those with no next visit first (they
// need one), then the soonest planned day. Ready to measure: longest ready
// first.
export function splitWonOrders(rows = []) {
  const waiting = []
  const ready = []
  const visits = []
  const measure = []
  const lists = { waiting, ready, visits, measure }
  for (const r of rows) lists[wonOrderStage(r)].push(r)
  const byWon = (a, b) => time(a.won_at) - time(b.won_at) || a.order_id - b.order_id
  waiting.sort(byWon)
  ready.sort(byWon)
  const dayTime = (d) => dayOf(d)?.getTime() ?? 0
  visits.sort((a, b) => {
    const pa = plannedDayFor(a)
    const pb = plannedDayFor(b)
    if ((pa == null) !== (pb == null)) return pa == null ? -1 : 1
    const ka = pa ?? a.last_done_on
    const kb = pb ?? b.last_done_on
    return dayTime(ka) - dayTime(kb) || a.order_id - b.order_id
  })
  measure.sort((a, b) => dayTime(a.last_done_on) - dayTime(b.last_done_on) || a.order_id - b.order_id)
  return { waiting, ready, visits, measure }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// "Sat 28 Dec" for a visit date (a DATE column), with the year when it isn't
// this one; "today" / "tomorrow" in front when it is.
export function visitDayLabel(date, now = new Date()) {
  const d = dayOf(date)
  if (!d) return null
  const base = `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${
    d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`
  }`
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const n = Math.round((d.getTime() - today) / 86400000)
  if (n === 0) return `Today · ${base}`
  if (n === 1) return `Tomorrow · ${base}`
  return base
}

// The day of the visit still to be made, or null. Takes a visit row
// (order_visits), a coordinator_orders() row, or one of the latter from before
// Step 3 (which only knew the first visit).
export function plannedDayFor(row) {
  if (!row) return null
  if (row.status !== undefined) return row.status === 'planned' ? row.planned_for ?? null : null
  if (row.planned_for) return row.planned_for
  return row.visit_status === 'planned' ? row.visit_planned_for ?? null : null
}

// Has a planned visit's day gone by without it being recorded?
export function isVisitOverdue(row, now = new Date()) {
  const d = dayOf(plannedDayFor(row))
  if (!d) return false
  return d.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

// The site's address for the visit: house no, locality, area — the parts
// there are, once each.
export function orderSiteAddress(row) {
  const parts = []
  for (const p of [row?.site_house_no, row?.site_locality, row?.site_area]) {
    const t = typeof p === 'string' ? p.trim() : ''
    if (t && !parts.some((x) => x.toLowerCase() === t.toLowerCase())) parts.push(t)
  }
  return parts.length ? parts.join(', ') : null
}

// ---------------------------------------------------------------------------
// Post-sales Step 3 — the site visit log on the lead page's "After the win"
// (POST-SALES.md §6, P25-P27; Schema/migration_post_sales_step3.sql). The
// `order` here is fetchOrderProgress()'s row, with its order_visits.

// Whether the civil work was ready when a visit found it. The values are the
// SQL CHECK on order_visits.civil_ready — ordersStep3.test.js reads the
// migration to keep the two in step.
export const CIVIL_READY_OPTIONS = [
  { value: 'yes', label: 'Yes' },
  { value: 'partial', label: 'Partly' },
  { value: 'no', label: 'No' },
]

export function civilReadyLabel(value) {
  return CIVIL_READY_OPTIONS.find((o) => o.value === value)?.label ?? '—'
}

// The visits in the order they were made or planned.
export function visitList(order) {
  return [...(order?.order_visits ?? [])]
    .filter((v) => v.status !== 'cancelled')
    .sort((a, b) => (a.visit_no ?? 0) - (b.visit_no ?? 0) || a.id - b.id)
}

export function plannedVisit(order) {
  return visitList(order).find((v) => v.status === 'planned') ?? null
}

// The most recently made visit — what the site looks like now.
export function lastDoneVisit(order) {
  const done = visitList(order).filter((v) => v.status === 'done')
  if (!done.length) return null
  return done.reduce((best, v) =>
    String(v.done_on) > String(best.done_on) || (v.done_on === best.done_on && (v.visit_no ?? 0) > (best.visit_no ?? 0)) ? v : best
  )
}

// The one line at the top of "After the win": what happens next. `key` says
// which control a handler is offered; `text` is worded for every viewer.
export function orderNextStep(order, now = new Date()) {
  const missing = visitGateMissing(order)
  const planned = plannedVisit(order)
  const last = lastDoneVisit(order)

  if (planned) {
    const label = visitDayLabel(planned.planned_for, now)
    const n = planned.visit_no
    if (isVisitOverdue(planned, now)) return { key: 'record', text: `Record what happened on visit ${n}`, visit: planned }
    if (label?.startsWith('Today')) return { key: 'record', text: `Visit ${n} is today`, visit: planned }
    return { key: 'planned', text: `Visit ${n} on ${label}`, visit: planned }
  }
  if (last) {
    if (last.ready_for_measurement) return { key: 'measure', text: 'Ready for final measurement' }
    return {
      key: 'next',
      text: last.next_visit_unknown ? 'Next visit not set yet — the client will call' : 'Next visit to be set',
    }
  }
  if (missing.length === 0) return { key: 'first_visit', text: 'First site visit to be set' }

  // Name the one document still out; "the two documents" when both are.
  const out = ORDER_DOCUMENTS.filter((d) => !documentReceivedAt(order, d.key))
  const docs = out.length > 1 ? 'the two documents' : out.length === 1 ? `the ${out[0].label}` : null
  if (!order?.booking_recorded_at) {
    return { key: 'gate', text: `Waiting for the booking amount${docs ? ` and ${docs}` : ''}` }
  }
  return { key: 'gate', text: `Collect ${docs} from the sales exec` }
}

// The four steps of the journey and where the order stands on each. Booking
// amount and documents run side by side, so both can be current at once.
export function journeySteps(order) {
  const booked = Boolean(order?.booking_recorded_at)
  const docs = ORDER_DOCUMENTS.every((d) => documentReceivedAt(order, d.key))
  const last = lastDoneVisit(order)
  const planned = plannedVisit(order)
  const ready = Boolean(last?.ready_for_measurement) && !planned
  const gate = booked && docs
  return [
    { key: 'booking', label: 'Booking amount', state: booked ? 'done' : 'current' },
    { key: 'documents', label: 'Documents from the sales exec', state: docs ? 'done' : 'current' },
    { key: 'visits', label: 'Site visits', state: ready ? 'done' : gate || last || planned ? 'current' : 'todo' },
    { key: 'measure', label: 'Ready for final measurement', state: ready ? 'done' : 'todo' },
  ]
}

// What's wrong with a visit record before it's sent, in the database's words
// (order_record_visit). null when it's fine. `values` is the form's state;
// `today` is 'YYYY-MM-DD'.
export function visitRecordError(values, today) {
  const { doneOn, engineerId, siteStage, civilReady, ready, nextDate, nextEngineerId, nextUnknown } = values ?? {}
  if (!doneOn || doneOn > today) return 'Pick the day the visit happened — today or earlier.'
  if (engineerId == null) return 'Pick a site engineer from the list.'
  if (!siteStage) return 'Pick the site stage found.'
  if (!civilReady) return 'Say whether the civil work is ready.'
  if (ready == null) return 'Say whether the site is ready for final measurement.'
  if (!ready && !nextUnknown && (!nextDate || nextDate < today || nextEngineerId == null)) {
    return "The site isn't ready — set the next visit (a date from today and a site engineer), or mark it not known yet."
  }
  return null
}
