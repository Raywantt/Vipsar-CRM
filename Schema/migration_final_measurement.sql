-- ============================================================
-- migration_final_measurement.sql   (post-sales, 2026-12-23)
--
-- THE FINAL MEASUREMENT: one entry per order, made after a site visit found the
-- site ready for it - "like a site visit, with more information" (owner,
-- 2026-12-23). No lots, no approval and no "submitted to" step for now.
--
--   order_measurements          one row per order: the day it was measured, who
--                               measured (a site engineer), the number of
--                               windows, whether the site needs frost glass,
--                               whether it needs an exhaust cut, remarks.
--                               "Days from the first visit" is worked out on
--                               screen, never stored.
--   order_record_measurement()  the order's coordinator or an owner, once, and
--                               only when the last visit found the site ready
--                               for final measurement with no visit still
--                               planned.
--   orders_board()              re-created with one more column, `measurement`
--                               (null until recorded; withheld from the
--                               accountant, like the visits).
--
-- Run it BEFORE the deploy (the new build selects the new column). Nothing the
-- previous build reads is changed.
-- RE-RUN NOTE: orders_board() is also defined by migration_orders_board.sql,
-- and order_events_event_check by migration_orders_simplify.sql - re-run THIS
-- file after either. Safe to run twice.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- STEP 1: the table
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_measurements (
  id                SERIAL PRIMARY KEY,
  order_id          INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  business          TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform')),
  measured_on       DATE NOT NULL,
  site_engineer_id  INTEGER NOT NULL REFERENCES site_engineers(id),
  windows           INTEGER NOT NULL CHECK (windows > 0),
  frost_glass       BOOLEAN NOT NULL,
  exhaust_cut       BOOLEAN NOT NULL,
  remarks           TEXT,
  is_test           BOOLEAN NOT NULL DEFAULT false,
  recorded_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by       INTEGER REFERENCES employees(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

REVOKE ALL ON order_measurements FROM anon, authenticated;
GRANT SELECT ON order_measurements TO authenticated;
GRANT SELECT ON order_measurements TO service_role;
REVOKE ALL ON SEQUENCE order_measurements_id_seq FROM anon, authenticated;
ALTER TABLE order_measurements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order_measurements_select" ON order_measurements;
CREATE POLICY "order_measurements_select" ON order_measurements FOR SELECT TO authenticated
  USING (order_id IN (SELECT o.id FROM orders o));

DROP POLICY IF EXISTS hide_test_accounts ON order_measurements;
CREATE POLICY hide_test_accounts ON order_measurements AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT viewer_sees_test_data()) OR NOT is_test);

DROP POLICY IF EXISTS business_scope ON order_measurements;
CREATE POLICY business_scope ON order_measurements AS RESTRICTIVE FOR SELECT TO authenticated
  USING (business = ANY((SELECT visible_businesses())::text[]));

ALTER TABLE order_events DROP CONSTRAINT IF EXISTS order_events_event_check;
ALTER TABLE order_events ADD CONSTRAINT order_events_event_check
  CHECK (event IN ('booking_recorded','booking_corrected','booking_undone',
                   'document_ticked','document_unticked',
                   'visit_set','visit_changed','visit_recorded','visit_cancelled',
                   'measurement_recorded'));


-- ------------------------------------------------------------
-- STEP 2: record the final measurement
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_record_measurement(
  p_order_id         integer,
  p_measured_on      date,
  p_site_engineer_id integer,
  p_windows          integer,
  p_frost_glass      boolean,
  p_exhaust_cut      boolean,
  p_remarks          text
)
RETURNS order_measurements
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o       orders;
  m       order_measurements;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_eng   text;
  v_ready boolean;
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT order_handler_ok(o.lead_id) THEN
    RAISE EXCEPTION 'Only the order''s sales coordinator or an owner can record its final measurement.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM order_measurements x WHERE x.order_id = o.id) THEN
    RAISE EXCEPTION 'The final measurement for this order is already recorded.' USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (SELECT 1 FROM order_visits v WHERE v.order_id = o.id AND v.status = 'planned') THEN
    RAISE EXCEPTION 'A site visit is still planned. Record it first.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT v.ready_for_measurement INTO v_ready FROM order_visits v
   WHERE v.order_id = o.id AND v.status = 'done'
   ORDER BY v.done_on DESC, v.visit_no DESC LIMIT 1;
  IF v_ready IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'The final measurement can be recorded once a site visit has found the site ready for it.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_measured_on IS NULL OR p_measured_on > v_today THEN
    RAISE EXCEPTION 'Pick the day it was measured - today or earlier.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT e.name INTO v_eng FROM site_engineers e WHERE e.id = p_site_engineer_id AND e.is_active;
  IF v_eng IS NULL THEN
    RAISE EXCEPTION 'Pick who measured from the list.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_windows IS NULL OR p_windows <= 0 THEN
    RAISE EXCEPTION 'Enter the number of windows (more than 0).' USING ERRCODE = 'check_violation';
  END IF;
  IF p_frost_glass IS NULL THEN
    RAISE EXCEPTION 'Say whether the site needs frost glass.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_exhaust_cut IS NULL THEN
    RAISE EXCEPTION 'Say whether the site needs an exhaust cut.' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO order_measurements (order_id, business, measured_on, site_engineer_id, windows,
                                  frost_glass, exhaust_cut, remarks, is_test, recorded_by)
  VALUES (o.id, o.business, p_measured_on, p_site_engineer_id, p_windows,
          p_frost_glass, p_exhaust_cut, NULLIF(btrim(p_remarks), ''), o.is_test, current_employee_id())
  RETURNING * INTO m;

  INSERT INTO order_events (order_id, event, note, is_test, created_by)
  VALUES (o.id, 'measurement_recorded', format('%s · %s · %s windows', p_measured_on, v_eng, p_windows),
          o.is_test, current_employee_id());

  RETURN m;
END;
$$;

REVOKE EXECUTE ON FUNCTION order_record_measurement(integer, date, integer, integer, boolean, boolean, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION order_record_measurement(integer, date, integer, integer, boolean, boolean, text) TO authenticated;


-- ------------------------------------------------------------
-- STEP 3: orders_board() with the measurement (a full re-creation of
-- migration_orders_board.sql's function plus one column, `measurement`)
-- ------------------------------------------------------------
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
-- CHECKS (read-only) - run after the file:
--   SELECT column_name FROM information_schema.columns WHERE table_name = 'order_measurements' ORDER BY ordinal_position;
--   SELECT 'measurement' = ANY (SELECT a.attname FROM pg_proc p, unnest(p.proargnames) a(attname) WHERE p.proname = 'orders_board');  -- true
-- The behavioural check is Schema/verify_final_measurement.sql.
-- ------------------------------------------------------------
