-- ============================================================
-- MIGRATION: orders_board() - the ONE read behind the Orders screen
-- (2026-12-23)
--
-- POST-SALES.md section 7 (P28-P31). Every role gets the same Orders screen, so
-- every role needs the same answer in the same shape - not the three separate
-- reads there are today (accountant_orders(), coordinator_orders() and a plain
-- SELECT on orders). This function is that one read. The database decides what
-- each role may see; the screen only draws what comes back.
--
-- WHO SEES WHICH ORDERS (their own scope - the same rules the lead page and the
-- orders table already follow; verify_orders_board.sql checks the two agree):
--   owner                 every order
--   accountant            every order - order details only (P14)
--   sales coordinator     the orders they handle: their team's deals, and for
--                         the one named in post_sales_settings.bdm_orders_
--                         coordinator_id, a BDM's own deals (order_handler_ok)
--   sales manager         their own deals and their team's
--   sales executive       their own deals
--   BDM                   deals they brought in (tagged) or work themselves
--   estimation executive  booked orders (token recorded) - P6
--   anyone else           nothing (the Production Executive has no job after a
--                         win yet)
--
-- WHAT EACH ROLE GETS INSIDE A ROW
--   booking_amount / mode / note   accountant + owner only (P13, P24)
--   party_mobile                   everyone except the accountant (P14)
--   documents, visits              everyone except the accountant (P14) - she
--                                  sees the order's details and the token, not
--                                  the site work
--   visits                         one JSON array per order, in the SAME shape
--                                  the lead page's own read builds (nested
--                                  site_engineers / exec / recorder names), so
--                                  the "After the win" section draws from a
--                                  board row or from the lead page unchanged
--
-- SECURITY DEFINER, as the two reads it replaces were: the accountant has no
-- policy on orders, leads or parties, and the money columns are granted to
-- nobody on the table. It re-applies the test scope (order_test_scope_ok) and
-- Tostem-only itself. A pure ADDITION: nothing is changed or removed, so it
-- can run before or after the app deploy. accountant_orders() and
-- coordinator_orders() stay until the screens using them are retired.
--
-- RE-RUN: safe. No later file in the post-sales set redefines orders_board().
-- ============================================================

BEGIN;

DROP FUNCTION IF EXISTS orders_board();
CREATE FUNCTION orders_board()
RETURNS TABLE (
  order_id                     integer,
  lead_id                      integer,
  won_at                       timestamptz,
  is_test                      boolean,
  party_name                   text,
  party_mobile                 text,
  site_nickname                text,
  site_locality                text,
  site_house_no                text,
  site_area                    text,
  office_territory             text,
  order_value                  numeric,
  owner_employee_id            integer,
  owner_name                   text,
  booking_recorded_at          timestamptz,
  booking_recorded_by_name     text,
  booking_amount               numeric,
  booking_mode                 text,
  booking_note                 text,
  booking_corrected_at         timestamptz,
  joinery_details_received_at  timestamptz,
  joinery_by_name              text,
  design_sheet_received_at     timestamptz,
  design_by_name               text,
  visits                       jsonb,
  can_open_lead                boolean,
  can_handle                   boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (
    SELECT current_employee_role() AS role,
           current_employee_id()   AS id
  )
  SELECT o.id, o.lead_id, o.won_at, o.is_test,
         p.name,
         CASE WHEN me.role <> 'accountant' THEN p.mobile END,
         s.nickname, s.locality, s.house_no, a.area_name,
         l.office_territory,
         l.order_value,
         l.owner_employee_id, ow.name,
         o.booking_recorded_at,
         CASE WHEN me.role IN ('accountant', 'owner') THEN rb.name END,
         CASE WHEN me.role IN ('accountant', 'owner') THEN o.booking_amount END,
         CASE WHEN me.role IN ('accountant', 'owner') THEN o.booking_mode END,
         CASE WHEN me.role IN ('accountant', 'owner') THEN o.booking_note END,
         CASE WHEN me.role IN ('accountant', 'owner') THEN o.booking_corrected_at END,
         CASE WHEN me.role <> 'accountant' THEN o.joinery_details_received_at END,
         CASE WHEN me.role <> 'accountant' THEN jd.name END,
         CASE WHEN me.role <> 'accountant' THEN o.design_sheet_received_at END,
         CASE WHEN me.role <> 'accountant' THEN ds.name END,
         CASE WHEN me.role <> 'accountant' THEN
           (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                     'id',                    v.id,
                     'visit_no',              v.visit_no,
                     'kind',                  v.kind,
                     'status',                v.status,
                     'planned_for',           v.planned_for,
                     'done_on',               v.done_on,
                     'recorded_at',           v.recorded_at,
                     'site_stage_found',      v.site_stage_found,
                     'civil_ready',           v.civil_ready,
                     'points_to_fix',         v.points_to_fix,
                     'ready_for_measurement', v.ready_for_measurement,
                     'remarks',               v.remarks,
                     'next_visit_unknown',    v.next_visit_unknown,
                     'site_engineer_id',      v.site_engineer_id,
                     'site_engineers',        jsonb_build_object('name', se.name),
                     'exec',                  jsonb_build_object('name', vx.name),
                     'recorder',              jsonb_build_object('name', rc.name)
                   ) ORDER BY v.visit_no), '[]'::jsonb)
              FROM order_visits v
              LEFT JOIN site_engineers se ON se.id = v.site_engineer_id
              LEFT JOIN employees vx      ON vx.id = v.sales_exec_id
              LEFT JOIN employees rc      ON rc.id = v.recorded_by
             WHERE v.order_id = o.id)
         END,
         (me.role <> 'accountant'),
         order_handler_ok(o.lead_id)
    FROM orders o
    CROSS JOIN me
    JOIN leads l            ON l.id = o.lead_id
    LEFT JOIN parties p     ON p.id = l.party_id
    LEFT JOIN sites s       ON s.id = l.site_id
    LEFT JOIN areas a       ON a.id = s.area_id
    LEFT JOIN employees ow  ON ow.id = l.owner_employee_id
    LEFT JOIN employees rb  ON rb.id = o.booking_recorded_by
    LEFT JOIN employees jd  ON jd.id = o.joinery_details_received_by
    LEFT JOIN employees ds  ON ds.id = o.design_sheet_received_by
   WHERE o.business = 'tostem'
     AND order_test_scope_ok(o.is_test)
     AND CASE me.role
           WHEN 'owner'                         THEN true
           WHEN 'accountant'                    THEN true
           WHEN 'sales_coordinator'             THEN order_handler_ok(o.lead_id)
           WHEN 'sales_manager'                 THEN l.owner_employee_id = me.id
                                                     OR l.owner_employee_id = ANY(my_managed_member_ids())
           WHEN 'sales_executive'               THEN l.owner_employee_id = me.id
           WHEN 'business_development_manager' THEN l.bdm_employee_id = me.id
                                                     OR l.owner_employee_id = me.id
           WHEN 'estimation_executive'          THEN o.booking_recorded_at IS NOT NULL
                                                     AND o.is_test = my_is_test_account()
           ELSE false
         END
   ORDER BY o.won_at DESC, o.id DESC;
$$;

REVOKE EXECUTE ON FUNCTION orders_board() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION orders_board() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------
-- CHECK (read-only) - run after the file:
--   SELECT proname, prosecdef FROM pg_proc WHERE proname = 'orders_board';   -- 1 row, prosecdef = true
-- The behavioural check is Schema/verify_orders_board.sql (run as the owner in
-- the SQL Editor; it rolls itself back and ends in a red error box that holds
-- the report).
-- ------------------------------------------------------------
