// Reads and actions for post-sales Step 1 (POST-SALES.md §4). Nobody writes
// `orders` directly — there is no INSERT/UPDATE/DELETE grant on it. An order
// is opened by a trigger when a Tostem lead is marked Won (orders_from_won),
// and its token goes in through the two SECURITY DEFINER functions in
// Schema/migration_post_sales.sql, each of which re-checks role and test
// scope itself. This module only reads, and calls those functions.
//
// No screen uses these yet: the screens come from the owner's Claude Design
// boards. They're written now so the database and the app's half are tested
// together, and so a screen built later is a matter of drawing it.
import { supabase } from './supabaseClient'
import { fetchAllRows } from './fetchAllRows'
import { parseBookingAmount } from './orders'

// The accountant's orders — order details only (P14). Every order, newest won
// first; orders.js's splitOrders() makes her two lists out of it. Also answers
// an owner. Anyone else gets an empty list (the function returns nothing).
export function fetchAccountantOrders() {
  return fetchAllRows(() => supabase.rpc('accountant_orders', {}, { count: 'exact' }), {
    orderBy: 'order_id',
    ascending: false,
  })
}

// What one booked order shows on the Estimation Executive's Booked orders
// list (P6), and what an owner or a lead's own people read about it. RLS
// decides the rows: the Estimation Executive gets booked orders of her own
// test kind, the sales roles the orders on leads they can already see. The
// lead embed reads through her desk_select (widened to booked orders), so she
// can open the lead — the same read-only page she has for RFQs.
export const ORDER_SELECT =
  'id, lead_id, won_at, is_test, booking_amount, booking_mode, booking_note, booking_recorded_at, booking_corrected_at, ' +
  'recorded_by:employees!booking_recorded_by(name), ' +
  'leads(id, order_value, current_stage, office_territory, owner_employee_id, ' +
  'parties!party_id(name), sites(nickname, locality, house_no), owner:employees!owner_employee_id(name))'

// Booked orders (token recorded), latest booked first.
export function fetchBookedOrders() {
  return fetchAllRows(
    () =>
      supabase
        .from('orders')
        .select(ORDER_SELECT, { count: 'exact' })
        .not('booking_recorded_at', 'is', null)
        .order('booking_recorded_at', { ascending: false }),
    { ascending: false }
  )
}

// The order on one lead, or null — for the lead page once it shows the token.
export async function fetchOrderForLead(leadId) {
  const { data, error } = await supabase.from('orders').select(ORDER_SELECT).eq('lead_id', leadId).maybeSingle()
  return { data: data ?? null, error }
}

function bookingArgs(orderId, { amount, mode, note }) {
  return {
    p_order_id: orderId,
    p_amount: parseBookingAmount(amount),
    p_mode: mode,
    p_note: note?.trim() ? note.trim() : null,
  }
}

// Record an order's token: the accountant, or an owner. Once per order — a
// second one is refused with the database's own message. The CRM stamps the
// date and time; nothing here sends one.
export function recordBooking(orderId, booking) {
  return supabase.rpc('order_record_booking', bookingArgs(orderId, booking))
}

// Change a token already recorded — owners only (P13). The original
// recorded time stays; the correction gets its own stamp.
export function correctBooking(orderId, booking) {
  return supabase.rpc('order_correct_booking', bookingArgs(orderId, booking))
}
