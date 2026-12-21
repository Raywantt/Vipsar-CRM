import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  BOOKING_MODES,
  bookingModeLabel,
  bookingInputError,
  isBooked,
  orderLeadName,
  parseBookingAmount,
  splitOrders,
  ordersMonthStats,
  daysAgoLabel,
  orderDay,
  orderStamp,
} from './orders'

const SQL = readFileSync(resolve(process.cwd(), 'Schema/migration_post_sales.sql'), 'utf8')

// The payment modes are a closed list in two places — the orders CHECK and
// order_check_booking_input() — and here. A mode the app offers that the
// database refuses is a token that can't be saved.
describe('BOOKING_MODES', () => {
  it('matches the SQL CHECK and the function, value for value', () => {
    const values = BOOKING_MODES.map((m) => m.value)
    expect(values).toEqual(['cash', 'cheque', 'upi', 'bank_transfer'])
    const lists = SQL.match(/IN \('cash','cheque','upi','bank_transfer'\)/g) ?? []
    expect(lists.length).toBe(2)
  })

  it('labels each mode, and falls back to the stored value', () => {
    expect(bookingModeLabel('upi')).toBe('UPI')
    expect(bookingModeLabel('bank_transfer')).toBe('Bank transfer')
    expect(bookingModeLabel('barter')).toBe('barter')
    expect(bookingModeLabel(null)).toBe('—')
  })
})

describe('isBooked', () => {
  it('is true once the token is recorded, and only then', () => {
    expect(isBooked({ booking_recorded_at: '2026-12-21T10:00:00+00:00' })).toBe(true)
    expect(isBooked({ booking_recorded_at: null })).toBe(false)
    expect(isBooked(null)).toBe(false)
  })
})

// Mirrors order_check_booking_input(), word for word, so the form can say it
// before the request does.
describe('bookingInputError', () => {
  it('asks for an amount above zero', () => {
    const msg = 'Enter the booking amount (more than ₹0).'
    expect(bookingInputError({ amount: '', mode: 'cash' })).toBe(msg)
    expect(bookingInputError({ amount: '0', mode: 'cash' })).toBe(msg)
    expect(bookingInputError({ amount: '-5', mode: 'cash' })).toBe(msg)
    expect(bookingInputError({ amount: 'abc', mode: 'cash' })).toBe(msg)
    expect(SQL).toContain(msg)
  })

  it('asks for a known payment mode', () => {
    const msg = 'Pick how it was paid: cash, cheque, UPI or bank transfer.'
    expect(bookingInputError({ amount: '25000', mode: null })).toBe(msg)
    expect(bookingInputError({ amount: '25000', mode: 'card' })).toBe(msg)
    expect(SQL).toContain(msg)
  })

  it('accepts a typed amount with commas or a rupee sign', () => {
    expect(bookingInputError({ amount: '₹25,000', mode: 'upi' })).toBeNull()
    expect(bookingInputError({ amount: 25000, mode: 'cheque' })).toBeNull()
  })
})

describe('parseBookingAmount', () => {
  it('turns the field text into the number the database takes', () => {
    expect(parseBookingAmount('25,000')).toBe(25000)
    expect(parseBookingAmount('₹ 1,00,000.456')).toBe(100000.46)
    expect(parseBookingAmount('')).toBeNull()
    expect(parseBookingAmount('0')).toBeNull()
  })
})

// accountant_orders() returns exactly the fields leadName.js reads, so the
// accountant's screens name a lead the way every other screen does.
describe('orderLeadName', () => {
  it('follows the app naming rule: party, then address, then nickname, then the id', () => {
    expect(orderLeadName({ lead_id: 7, party_name: 'Mr. Sharma', site_locality: 'Dugri' })).toBe('Mr. Sharma')
    expect(orderLeadName({ lead_id: 7, party_name: null, site_locality: 'Dugri', site_house_no: '450-D' })).toMatch(/Dugri/)
    expect(orderLeadName({ lead_id: 7, party_name: null, site_nickname: 'Corner plot' })).toBe('Corner plot')
    expect(orderLeadName({ lead_id: 7 })).toBe('Lead #7')
  })

  it('reads the columns accountant_orders() actually returns', () => {
    for (const col of ['party_name', 'site_nickname', 'site_locality', 'site_house_no', 'order_value', 'won_at']) {
      expect(SQL).toMatch(new RegExp(`^\\s+${col}\\s+\\w+`, 'm'))
    }
  })
})

describe('splitOrders', () => {
  const rows = [
    { order_id: 1, won_at: '2026-12-20T05:00:00+00:00', booking_recorded_at: null },
    { order_id: 2, won_at: '2026-12-18T05:00:00+00:00', booking_recorded_at: null },
    { order_id: 3, won_at: '2026-12-10T05:00:00+00:00', booking_recorded_at: '2026-12-12T05:00:00+00:00' },
    { order_id: 4, won_at: '2026-12-11T05:00:00+00:00', booking_recorded_at: '2026-12-19T05:00:00+00:00' },
  ]

  it('puts orders waiting for a token longest-waiting first', () => {
    expect(splitOrders(rows).waiting.map((r) => r.order_id)).toEqual([2, 1])
  })

  it('puts booked orders latest-recorded first', () => {
    expect(splitOrders(rows).booked.map((r) => r.order_id)).toEqual([4, 3])
  })

  it('copes with nothing', () => {
    expect(splitOrders()).toEqual({ waiting: [], booked: [] })
  })
})

// The database rules the app leans on, pinned so a later edit to the file
// can't drop them without a red test.
describe('migration_post_sales.sql', () => {
  it('opens orders for Tostem only, and only while the switch is on', () => {
    expect(SQL).toContain("NEW.business <> 'tostem'")
    expect(SQL).toContain('NOT post_sales_is_live()')
  })

  it('stores no order value on the order (P12)', () => {
    const table = SQL.slice(SQL.indexOf('CREATE TABLE IF NOT EXISTS orders'), SQL.indexOf('CREATE TABLE IF NOT EXISTS order_events'))
    expect(table).not.toMatch(/order_value/)
  })

  it('keeps every older desk_lead_ids() branch and adds booked orders', () => {
    const fn = SQL.slice(SQL.indexOf('CREATE OR REPLACE FUNCTION desk_lead_ids()'))
    expect(fn).toContain("r.status = 'with_technical'")
    expect(fn).toContain("r.status IN ('with_estimation', 'with_lixil')")
    expect(fn).toContain("lt.status = 'quoted'")
    expect(fn).toContain('o.booking_recorded_at IS NOT NULL')
  })

  it('gives the accountant no policy on the orders table (P14)', () => {
    const policies = [...SQL.matchAll(/CREATE POLICY[^\n]*ON orders[\s\S]*?\);/g)].map((m) => m[0])
    expect(policies.length).toBeGreaterThan(0)
    for (const p of policies) expect(p).not.toMatch(/'accountant'/)
  })
})

describe('the accountant screen helpers', () => {
  const now = new Date(2026, 11, 21, 15, 0)
  const at = (y, m, d, h = 12) => new Date(y, m, d, h).toISOString()

  it('counts waiting, booked this month and rupees received this month', () => {
    const rows = [
      { order_id: 1, booking_recorded_at: null },
      { order_id: 2, booking_recorded_at: null },
      { order_id: 3, booking_recorded_at: at(2026, 11, 2), booking_amount: '25000.00' },
      { order_id: 4, booking_recorded_at: at(2026, 11, 20), booking_amount: 5000 },
      { order_id: 5, booking_recorded_at: at(2026, 10, 30), booking_amount: 99999 },
    ]
    expect(ordersMonthStats(rows, now)).toEqual({ waiting: 2, bookedThisMonth: 2, receivedThisMonth: 30000 })
    expect(ordersMonthStats([], now)).toEqual({ waiting: 0, bookedThisMonth: 0, receivedThisMonth: 0 })
  })

  it('says how long ago a deal was won by calendar day', () => {
    expect(daysAgoLabel(at(2026, 11, 21, 9), now)).toBe('today')
    expect(daysAgoLabel(at(2026, 11, 20, 23), now)).toBe('yesterday')
    expect(daysAgoLabel(at(2026, 11, 18), now)).toBe('3 days ago')
    expect(daysAgoLabel(null, now)).toBeNull()
  })

  it('names a day, adding the year only when it is not this year', () => {
    expect(orderDay(at(2026, 11, 21), now)).toBe('21 Dec')
    expect(orderDay(at(2025, 11, 21), now)).toBe('21 Dec 2025')
    expect(orderStamp(at(2026, 11, 21, 16), now)).toMatch(/^21 Dec, 4:00 pm$/)
  })
})
