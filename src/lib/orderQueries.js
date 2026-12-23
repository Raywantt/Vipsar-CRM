// Reads and actions for post-sales (POST-SALES.md §4 and §6). Nobody writes
// `orders` directly — there is no INSERT/UPDATE/DELETE grant on it. An order
// is opened by a trigger when a Tostem lead is marked Won (orders_from_won),
// and its token goes in through the two SECURITY DEFINER functions in
// Schema/migration_post_sales.sql, each of which re-checks role and test
// scope itself. This module only reads, and calls those functions.
// Step 2 (documents, the first visit) adds its reads and actions at the end.
import { supabase } from './supabaseClient'
import { fetchAllRows } from './fetchAllRows'

// The accountant's orders — order details only (P14). Every order, newest won
// first; orders.js's splitOrders() makes her two lists out of it. Also answers
// an owner. Anyone else gets an empty list (the function returns nothing).
export function fetchAccountantOrders() {
  return fetchAllRows(() => supabase.rpc('accountant_orders', {}, { count: 'exact' }), {
    orderBy: 'order_id',
    ascending: false,
  })
}

// The Orders screen's one read (POST-SALES.md section 7): every order the
// caller may see, newest won first, in one row shape for every role — the
// database decides the rows and which fields (the booking amount, the client's
// mobile, the documents and visits) each role gets. See orders_board() in
// Schema/migration_orders_board.sql; src/lib/ordersBoard.js shapes the rows.
export function fetchOrdersBoard() {
  return fetchAllRows(() => supabase.rpc('orders_board', {}, { count: 'exact' }), {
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
  'id, lead_id, won_at, is_test, booking_recorded_at, ' +
  'leads(id, order_value, current_stage, office_territory, owner_employee_id, ' +
  'parties!party_id(name), sites(nickname, locality, house_no), owner:employees!owner_employee_id(name))'
// No booking_amount / mode / note: since Step 2 those columns are granted to
// nobody on the table (migration_post_sales_step2.sql STEP 11) — asking for
// one fails the whole read. The amount reaches the accountant and the owner
// through accountant_orders() only.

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

// Mark an order's booking amount received — a plain yes, no figure (owner's
// ruling, 2026-12-23): the accountant, or an owner. Once per order — a second
// one is refused with the database's own message. The CRM stamps the date and
// time; nothing here sends one.
export function recordBooking(orderId) {
  return supabase.rpc('order_record_booking', { p_order_id: orderId })
}

// Undo a "received" — owners only, and only before any visit is planned.
export function undoBooking(orderId) {
  return supabase.rpc('order_undo_booking', { p_order_id: orderId })
}

// Cancel a planned visit — the order's coordinator or an owner.
export function cancelVisit(orderId, visitId) {
  return supabase.rpc('order_cancel_visit', { p_order_id: orderId, p_visit_id: visitId })
}

// ---------------------------------------------------------------------------
// Post-sales Step 2 (POST-SALES.md §6) — the documents and the first visit.

// The Won orders page: every order the caller handles (owner: all; a
// coordinator: their team's, and a BDM's deals for the named one — P9).
// coordinator_orders() returns everything the page shows; an exec gets nothing.
export function fetchCoordinatorOrders() {
  return fetchAllRows(() => supabase.rpc('coordinator_orders', {}, { count: 'exact' }), {
    orderBy: 'order_id',
    ascending: false,
  })
}

// The fixed site engineer list (P8 — names, no login), in its own order.
export function fetchSiteEngineers() {
  return fetchAllRows(
    () =>
      supabase
        .from('site_engineers')
        .select('id, name, sort_order', { count: 'exact' })
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
    {}
  )
}

// The order on one lead, for the lead page's progress card (owner's choice:
// everyone who can open the lead sees it). The booking amount is not among
// the granted columns — the card says "received" with the date. null when the
// lead has no order (won before the switch, or Seaform).
export async function fetchOrderProgress(leadId) {
  const { data, error } = await supabase
    .from('orders')
    .select(
      'id, lead_id, won_at, booking_recorded_at, joinery_details_received_at, design_sheet_received_at, ' +
        'joinery_by:employees!joinery_details_received_by(name), design_by:employees!design_sheet_received_by(name), ' +
        'order_visits(id, visit_no, kind, status, planned_for, done_on, recorded_at, site_stage_found, civil_ready, ' +
        'points_to_fix, ready_for_measurement, remarks, next_visit_unknown, site_engineer_id, ' +
        'site_engineers(name), exec:employees!sales_exec_id(name), recorder:employees!recorded_by(name))'
    )
    .eq('lead_id', leadId)
    .maybeSingle()
  return { data: data ?? null, error }
}

// Tick (or untick) one of the two documents: 'joinery_details' | 'design_sheet'.
export function tickOrderDocument(orderId, document, received) {
  return supabase.rpc('order_tick_document', { p_order_id: orderId, p_document: document, p_received: received })
}

// Set the first visit, or move a planned one. `date` is 'YYYY-MM-DD'.
export function setFirstVisit(orderId, date, siteEngineerId) {
  return supabase.rpc('order_set_first_visit', {
    p_order_id: orderId,
    p_planned_for: date,
    p_site_engineer_id: siteEngineerId,
  })
}

// Post-sales Step 3 — record what a visit found. `visitId` is the planned
// visit being recorded, or null for one that wasn't planned. The database
// re-checks everything (order_record_visit); the site stage found also lands
// on the lead's site (P20).
export function recordVisit(orderId, visitId, values) {
  const notReady = values.ready === false
  return supabase.rpc('order_record_visit', {
    p_order_id: orderId,
    p_visit_id: visitId,
    p_done_on: values.doneOn,
    p_site_engineer_id: values.engineerId,
    p_site_stage: values.siteStage,
    p_civil_ready: values.civilReady,
    p_points: values.points?.trim() ? values.points.trim() : null,
    p_ready: values.ready,
    p_remarks: values.remarks?.trim() ? values.remarks.trim() : null,
    // The next visit is optional: both parts, or neither.
    p_next_date: notReady && values.nextDate && values.nextEngineerId != null ? values.nextDate : null,
    p_next_engineer_id: notReady && values.nextDate && values.nextEngineerId != null ? values.nextEngineerId : null,
    p_next_unknown: false,
  })
}

// Plan (or move) the visit after the last recorded one. Alerts nobody.
export function setNextVisit(orderId, date, siteEngineerId) {
  return supabase.rpc('order_set_next_visit', {
    p_order_id: orderId,
    p_planned_for: date,
    p_site_engineer_id: siteEngineerId,
  })
}
