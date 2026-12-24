-- ============================================================
-- Estimation Executive sees every won order (owner, 2026-12-24)
--
-- Until now she read an order only once the accountant had recorded the booking
-- (token). She now sees them from the moment the deal is won, exactly as the
-- owner's Orders screen lists them, READ ONLY. Three places decided "booked only";
-- all three change, and nothing else:
--   1. policy orders_estimation_select   (the lead page's "After the win", and
--      through it order_visits / order_measurements / order_dockets)
--   2. desk_lead_ids()                   (so she can open those leads, read-only)
--   3. orders_board()                    (the Orders screen's list)
-- She still gets NO booking amount (orders_board keeps the money columns out,
-- the table is column-granted without them) and no write function.
--
-- Bodies are VERBATIM the live ones (migration_production_docket.sql's
-- orders_board, migration_post_sales.sql's desk_lead_ids) with only the
-- "booked" test removed.
-- Re-running migration_post_sales.sql, migration_rfq_desk_in_process.sql,
-- migration_final_measurement.sql, migration_orders_board.sql or
-- migration_production_docket.sql puts the booked-only rule back: re-run this
-- file straight after any of them.
-- ============================================================
BEGIN;

DROP POLICY IF EXISTS "orders_estimation_select" ON orders;
CREATE POLICY "orders_estimation_select" ON orders FOR SELECT TO authenticated USING (
  (SELECT current_employee_role()) = 'estimation_executive'
  AND is_test = (SELECT my_is_test_account())
);

CREATE OR REPLACE FUNCTION desk_lead_ids()
RETURNS integer[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (SELECT current_employee_role() AS role, my_is_test_account() AS is_test),
  latest AS (
    SELECT DISTINCT ON (r.lead_id) r.lead_id, r.status
      FROM rfqs r, me
     WHERE me.role = 'estimation_executive'
       AND r.is_test = me.is_test
       AND r.status <> 'withdrawn'
     ORDER BY r.lead_id, r.raised_at DESC, r.id DESC
  )
  SELECT COALESCE(array_agg(DISTINCT x.lead_id), '{}')
    FROM (
      -- Production Executive: waiting at the technical check.
      SELECT r.lead_id FROM rfqs r, me
       WHERE me.role = 'production_executive'
         AND r.is_test = me.is_test
         AND r.status = 'with_technical'
      UNION ALL
      -- Estimation Executive: waiting for estimation, or with Lixil.
      SELECT r.lead_id FROM rfqs r, me
       WHERE me.role = 'estimation_executive'
         AND r.is_test = me.is_test
         AND r.status IN ('with_estimation', 'with_lixil')
      UNION ALL
      -- Estimation Executive: the lead's latest word is a quote, and the deal
      -- is still open — where a price revision starts.
      SELECT lt.lead_id FROM latest lt
        JOIN leads l ON l.id = lt.lead_id
       WHERE lt.status = 'quoted'
         AND COALESCE(l.current_stage, 'calling') NOT IN ('won', 'lost')
      UNION ALL
      -- Estimation Executive: every order of her own test kind, from the win (2026-12-24).
      SELECT o.lead_id FROM orders o, me
       WHERE me.role = 'estimation_executive'
         AND o.is_test = me.is_test
    ) x;
$$;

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
  measurement                  jsonb,
  docket                       jsonb,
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
         CASE WHEN me.role <> 'accountant' THEN
           (SELECT jsonb_build_object(
                     'id',            m.id,
                     'measured_on',   m.measured_on,
                     'windows',       m.windows,
                     'frost_glass',   m.frost_glass,
                     'exhaust_cut',   m.exhaust_cut,
                     'remarks',       m.remarks,
                     'recorded_at',   m.recorded_at,
                     'site_engineers', jsonb_build_object('name', me2.name),
                     'recorder',       jsonb_build_object('name', rc2.name))
              FROM order_measurements m
              LEFT JOIN site_engineers me2 ON me2.id = m.site_engineer_id
              LEFT JOIN employees rc2      ON rc2.id = m.recorded_by
             WHERE m.order_id = o.id)
         END,
         CASE WHEN me.role <> 'accountant' THEN
           (SELECT jsonb_build_object(
                     'id',               d.id,
                     'shipping_type',    d.shipping_type,
                     'colours',          to_jsonb(d.colours),
                     'total_windows',    d.total_windows,
                     'ms_used',          d.ms_used,
                     'submerge_windows', d.submerge_windows,
                     'made_at',          d.made_at,
                     'maker',            jsonb_build_object('name', mk.name),
                     'corrected_at',     d.corrected_at,
                     'corrector',        jsonb_build_object('name', cr.name))
              FROM order_dockets d
              LEFT JOIN employees mk ON mk.id = d.made_by
              LEFT JOIN employees cr ON cr.id = d.corrected_by
             WHERE d.order_id = o.id)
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
           WHEN 'estimation_executive'          THEN o.is_test = my_is_test_account()
           ELSE false
         END
   ORDER BY o.won_at DESC, o.id DESC;
$$;

REVOKE EXECUTE ON FUNCTION orders_board() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION orders_board() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- CHECKS (read-only) - run after the file:
--   SELECT pg_get_functiondef('orders_board()'::regprocedure) NOT LIKE '%booking_recorded_at IS NOT NULL%AND o.is_test = my_is_test_account()%';  -- true
--   SELECT pg_get_functiondef('desk_lead_ids()'::regprocedure) NOT LIKE '%booking_recorded_at IS NOT NULL%';  -- true
