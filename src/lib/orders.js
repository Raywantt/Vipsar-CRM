// Post-sales Step 1 — the pure rules for an order (POST-SALES.md §4). No
// network calls: orderQueries.js reads, this shapes. The database is the real
// boundary (Schema/migration_post_sales.sql); everything here mirrors it so a
// screen can say the same thing before it asks.
import { leadDisplayName } from './leadName'
import { parseTimestamp } from './dbTime'

// An order is BOOKED once the accountant has marked the booking amount received
// (a plain yes — no figure is kept, 2026-12-23) — the moment it reaches the
// Estimation Executive (P6).
export function isBooked(order) {
  return order?.booking_recorded_at != null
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

// A DATE column ("2026-12-28") as a local day — never new Date(date), which
// reads it as UTC midnight (CLAUDE.md, Dates and timestamps).
function dayOf(date) {
  if (!date) return null
  const d = new Date(`${String(date).slice(0, 10)}T00:00:00`)
  return Number.isNaN(d.getTime()) ? null : d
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
    if (label?.startsWith('Tomorrow')) return { key: 'planned', text: `Visit ${n} is tomorrow · ${label.split(' · ')[1]}`, visit: planned }
    return { key: 'planned', text: `Visit ${n} on ${label}`, visit: planned }
  }
  if (last) {
    if (last.ready_for_measurement) {
      if (!order?.measurement) return { key: 'measure', text: 'Ready for final measurement' }
      // The production docket (2026-12-24): `docket` is only known where the
      // board's row is the source (null = not made yet, undefined = not read).
      if (order.docket) return { key: 'measured', text: 'Production docket made' }
      if (order.docket === null) return { key: 'measured', text: 'Waiting for the production docket' }
      return { key: 'measured', text: 'Final measurement done' }
    }
    return { key: 'next', text: 'Next visit to be set' }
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
  const measured = ready && Boolean(order?.measurement)
  const gate = booked && docs
  return [
    { key: 'booking', label: 'Booking amount', state: booked ? 'done' : 'current' },
    { key: 'documents', label: 'Documents from the sales exec', state: docs ? 'done' : 'current' },
    { key: 'visits', label: 'Site visits', state: ready ? 'done' : gate || last || planned ? 'current' : 'todo' },
    { key: 'measure', label: 'Final measurement', state: measured ? 'done' : ready ? 'current' : 'todo' },
  ]
}

// What's wrong with a visit record before it's sent, in the database's words
// (order_record_visit). null when it's fine. `values` is the form's state;
// `today` is 'YYYY-MM-DD'.
export function visitRecordError(values, today) {
  const { doneOn, engineerId, siteStage, civilReady, ready, nextDate, nextEngineerId } = values ?? {}
  if (!doneOn || doneOn > today) return 'Pick the day the visit happened — today or earlier.'
  if (engineerId == null) return 'Pick a site engineer from the list.'
  if (!siteStage) return 'Pick the site stage found.'
  if (!civilReady) return 'Say whether the civil work is ready.'
  if (ready == null) return 'Say whether the site is ready for final measurement.'
  // The next visit is optional, but half of one isn't: a date and an engineer, or neither.
  if (ready === false && (nextDate || nextEngineerId != null) && (!nextDate || nextDate < today || nextEngineerId == null)) {
    return 'For the next visit, pick a date from today and a site engineer.'
  }
  return null
}

// ---------------------------------------------------------------------------
// The final measurement (owner, 2026-12-23; Schema/migration_final_measurement.sql):
// ONE entry per order, made once a site visit has found the site ready — like a
// visit, with more to say. No lots, no approval, no "submitted to" step.
// `order.measurement` is orders_board()'s object, or null until recorded.

// The day the first visit was made, for "N days after the first visit".
function firstVisitDay(order) {
  const first = visitList(order).find((v) => v.status === 'done') ?? null
  return first?.done_on ?? null
}

// Whole days from the first visit to the measurement, or null when either day
// is missing. Worked out here, never stored.
export function daysFromFirstVisit(order) {
  const a = dayOf(firstVisitDay(order))
  const b = dayOf(order?.measurement?.measured_on)
  if (!a || !b) return null
  return Math.round((b.getTime() - a.getTime()) / 86400000)
}

// What's wrong with a measurement before it's sent, in the database's words
// (order_record_measurement). null when it's fine. `values` is the form's
// state; `today` is 'YYYY-MM-DD'.
export function measurementError(values, today) {
  const { measuredOn, engineerId, windows, frost, exhaust } = values ?? {}
  if (!measuredOn || measuredOn > today) return 'Pick the day it was measured — today or earlier.'
  if (engineerId == null) return 'Pick who measured from the list.'
  const n = Number(windows)
  if (!Number.isInteger(n) || n <= 0) return 'Enter the number of windows (more than 0).'
  if (frost == null) return 'Say whether the site needs frost glass.'
  if (exhaust == null) return 'Say whether the site needs an exhaust cut.'
  return null
}
