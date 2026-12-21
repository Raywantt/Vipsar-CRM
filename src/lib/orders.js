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
