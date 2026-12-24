-- ============================================================
-- migration_production_docket.sql   (post-sales, 2026-12-24)
--
-- THE PRODUCTION DOCKET: once the final measurement is in, the Production
-- Executive makes the production docket and records it in the CRM (owner,
-- 2026-12-24). One entry per order:
--   shipping    TTC or Quick Ship
--   colours     one or MORE of a fixed list (docket_colours - changed by SQL, no code)
--   windows     the total window count (the form starts from the measured
--               number; what she saves is kept)
--   MS used     yes / no
--   submerge    how many submerge windows (0 or more, not above the total)
--
--   docket_colours             the colour pick list
--   order_dockets              one row per order
--   order_make_docket()        the Production Executive or an owner, once, only
--                              after the final measurement
--   order_correct_docket()     the same two, to fix a saved docket (who and
--                              when are kept)
--   docket_queue()             the Production Executive's own list: deals whose
--                              measurement is in and docket isn't (order
--                              details + measurement facts only - no phone, no
--                              lead, no money)
--   alerts                     'order_measured' -> every active Production
--                              Executive when the final measurement is saved;
--                              'order_docket_made' -> every active Estimation
--                              Executive when the docket is made. Making the
--                              docket also marks the Production Executive's own
--                              'order_measured' alert for that deal as seen.
--   orders_board()             re-created with one more column, `docket`
--                              (withheld from the accountant, like the visits)
--
-- Run it BEFORE the deploy (the new build selects the new column). Nothing the
-- previous build reads is changed.
-- RE-RUN NOTE: orders_board() is also defined by migration_final_measurement.sql
-- and migration_orders_board.sql, order_events_event_check by
-- migration_orders_simplify.sql / migration_final_measurement.sql, and
-- notifications_kind_check by many files - re-run THIS file after any of them.
-- Safe to run twice.
--
-- COLOURS: STEP 1 seeds the owner's four (Autumn Brown, Dusk Grey, Natural
-- White, Shine Grey). Add or retire one any time with a plain INSERT / UPDATE
-- on docket_colours - nothing in the app changes.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- STEP 1: the colour list
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS docket_colours (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT true
);
REVOKE ALL ON docket_colours FROM anon, authenticated;
GRANT SELECT ON docket_colours TO authenticated;
GRANT SELECT ON docket_colours TO service_role;
REVOKE ALL ON SEQUENCE docket_colours_id_seq FROM anon, authenticated;
ALTER TABLE docket_colours ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "docket_colours_select" ON docket_colours;
CREATE POLICY "docket_colours_select" ON docket_colours FOR SELECT TO authenticated
  USING ((SELECT current_employee_id()) IS NOT NULL);


INSERT INTO docket_colours (name, sort_order) VALUES
  ('AUTUMN BROWN', 1),
  ('DUSK GREY',    2),
  ('NATURAL WHITE', 3),
  ('SHINE GREY',   4)
ON CONFLICT (name) DO NOTHING;


-- ------------------------------------------------------------
-- STEP 2: the docket - one row per order
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_dockets (
  id                SERIAL PRIMARY KEY,
  order_id          INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  business          TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform')),
  shipping_type     TEXT NOT NULL CHECK (shipping_type IN ('ttc','quick_ship')),
  colours           TEXT[] NOT NULL CHECK (cardinality(colours) > 0),
  total_windows     INTEGER NOT NULL CHECK (total_windows > 0),
  ms_used           BOOLEAN NOT NULL,
  submerge_windows  INTEGER NOT NULL CHECK (submerge_windows >= 0),
  is_test           BOOLEAN NOT NULL DEFAULT false,
  made_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  made_by           INTEGER REFERENCES employees(id),
  corrected_at      TIMESTAMPTZ,
  corrected_by      INTEGER REFERENCES employees(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT order_dockets_submerge_within_total CHECK (submerge_windows <= total_windows)
);

REVOKE ALL ON order_dockets FROM anon, authenticated;
GRANT SELECT ON order_dockets TO authenticated;
GRANT SELECT ON order_dockets TO service_role;
REVOKE ALL ON SEQUENCE order_dockets_id_seq FROM anon, authenticated;
ALTER TABLE order_dockets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order_dockets_select" ON order_dockets;
CREATE POLICY "order_dockets_select" ON order_dockets FOR SELECT TO authenticated
  USING (order_id IN (SELECT o.id FROM orders o));

DROP POLICY IF EXISTS hide_test_accounts ON order_dockets;
CREATE POLICY hide_test_accounts ON order_dockets AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT viewer_sees_test_data()) OR NOT is_test);

DROP POLICY IF EXISTS business_scope ON order_dockets;
CREATE POLICY business_scope ON order_dockets AS RESTRICTIVE FOR SELECT TO authenticated
  USING (business = ANY((SELECT visible_businesses())::text[]));

ALTER TABLE order_events DROP CONSTRAINT IF EXISTS order_events_event_check;
ALTER TABLE order_events ADD CONSTRAINT order_events_event_check
  CHECK (event IN ('booking_recorded','booking_corrected','booking_undone',
                   'document_ticked','document_unticked',
                   'visit_set','visit_changed','visit_recorded','visit_cancelled',
                   'measurement_recorded',
                   'docket_made','docket_corrected'));

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('lead_assigned', 'lixil_lead_created',
                  'bdm_pool_lead', 'bdm_pool_nudge',
                  'bdm_lead_assigned', 'bdm_lead_won', 'bdm_lead_lost',
                  'rfq_new', 'rfq_approved', 'rfq_sent_back', 'rfq_bounced', 'rfq_quote_ready',
                  'order_won', 'order_docs_due', 'order_visit_set',
                  'order_measured', 'order_docket_made'));


-- ------------------------------------------------------------
-- STEP 3: the two actions (SECURITY DEFINER - the only writers)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION docket_check_input(
  p_shipping_type    text,
  p_colours          text[],
  p_total_windows    integer,
  p_ms_used          boolean,
  p_submerge_windows integer
) RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_colours text[];
BEGIN
  IF p_shipping_type IS NULL OR p_shipping_type NOT IN ('ttc', 'quick_ship') THEN
    RAISE EXCEPTION 'Pick the shipping: TTC or Quick Ship.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_colours IS NULL OR cardinality(p_colours) = 0 THEN
    RAISE EXCEPTION 'Pick at least one colour from the list.' USING ERRCODE = 'check_violation';
  END IF;
  -- Every colour must be on the list; kept in the list's own order, each once.
  SELECT array_agg(c.name ORDER BY c.sort_order, c.name) INTO v_colours
    FROM docket_colours c WHERE c.is_active AND c.name = ANY (p_colours);
  IF v_colours IS NULL
     OR cardinality(v_colours) <> (SELECT count(DISTINCT x) FROM unnest(p_colours) AS x) THEN
    RAISE EXCEPTION 'Pick the colours from the list.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_total_windows IS NULL OR p_total_windows <= 0 THEN
    RAISE EXCEPTION 'Enter the total number of windows (more than 0).' USING ERRCODE = 'check_violation';
  END IF;
  IF p_ms_used IS NULL THEN
    RAISE EXCEPTION 'Say whether MS is used.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_submerge_windows IS NULL OR p_submerge_windows < 0 THEN
    RAISE EXCEPTION 'Enter how many submerge windows there are (0 if none).' USING ERRCODE = 'check_violation';
  END IF;
  IF p_submerge_windows > p_total_windows THEN
    RAISE EXCEPTION 'Submerge windows can''t be more than the total windows.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN v_colours;
END;
$$;

CREATE OR REPLACE FUNCTION order_make_docket(
  p_order_id         integer,
  p_shipping_type    text,
  p_colours          text[],
  p_total_windows    integer,
  p_ms_used          boolean,
  p_submerge_windows integer
)
RETURNS order_dockets
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
  d order_dockets;
  v_colours text[];
BEGIN
  IF current_employee_role() NOT IN ('production_executive', 'owner') THEN
    RAISE EXCEPTION 'Only the Production Executive or an owner can make the production docket.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM order_measurements m WHERE m.order_id = o.id) THEN
    RAISE EXCEPTION 'The final measurement for this order is not in yet.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM order_dockets x WHERE x.order_id = o.id) THEN
    RAISE EXCEPTION 'The production docket for this order is already made.' USING ERRCODE = 'check_violation';
  END IF;

  v_colours := docket_check_input(p_shipping_type, p_colours, p_total_windows, p_ms_used, p_submerge_windows);

  INSERT INTO order_dockets (order_id, business, shipping_type, colours, total_windows, ms_used,
                             submerge_windows, is_test, made_by)
  VALUES (o.id, o.business, p_shipping_type, v_colours, p_total_windows, p_ms_used,
          p_submerge_windows, o.is_test, current_employee_id())
  RETURNING * INTO d;

  INSERT INTO order_events (order_id, event, note, is_test, created_by)
  VALUES (o.id, 'docket_made',
          format('%s · %s · %s windows', CASE p_shipping_type WHEN 'ttc' THEN 'TTC' ELSE 'Quick Ship' END, array_to_string(v_colours, ', '), p_total_windows),
          o.is_test, current_employee_id());

  RETURN d;
END;
$$;

CREATE OR REPLACE FUNCTION order_correct_docket(
  p_order_id         integer,
  p_shipping_type    text,
  p_colours          text[],
  p_total_windows    integer,
  p_ms_used          boolean,
  p_submerge_windows integer
)
RETURNS order_dockets
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
  d order_dockets;
  v_colours text[];
BEGIN
  IF current_employee_role() NOT IN ('production_executive', 'owner') THEN
    RAISE EXCEPTION 'Only the Production Executive or an owner can correct the production docket.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM order_dockets x WHERE x.order_id = o.id) THEN
    RAISE EXCEPTION 'There is no production docket to correct yet.' USING ERRCODE = 'check_violation';
  END IF;

  v_colours := docket_check_input(p_shipping_type, p_colours, p_total_windows, p_ms_used, p_submerge_windows);

  UPDATE order_dockets
     SET shipping_type = p_shipping_type, colours = v_colours, total_windows = p_total_windows,
         ms_used = p_ms_used, submerge_windows = p_submerge_windows,
         corrected_at = now(), corrected_by = current_employee_id()
   WHERE order_id = o.id
   RETURNING * INTO d;

  INSERT INTO order_events (order_id, event, note, is_test, created_by)
  VALUES (o.id, 'docket_corrected',
          format('%s · %s · %s windows', CASE p_shipping_type WHEN 'ttc' THEN 'TTC' ELSE 'Quick Ship' END, array_to_string(v_colours, ', '), p_total_windows),
          o.is_test, current_employee_id());

  RETURN d;
END;
$$;

REVOKE EXECUTE ON FUNCTION docket_check_input(text, text[], integer, boolean, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION order_make_docket(integer, text, text[], integer, boolean, integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION order_make_docket(integer, text, text[], integer, boolean, integer) TO authenticated;
REVOKE EXECUTE ON FUNCTION order_correct_docket(integer, text, text[], integer, boolean, integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION order_correct_docket(integer, text, text[], integer, boolean, integer) TO authenticated;


-- ------------------------------------------------------------
-- STEP 4: the two alerts (triggers, so no writer can forget them)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_measured_alert()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_lead integer;
BEGIN
  IF coalesce(current_setting('app.skip_assignment_notifications', true), 'off') = 'on' THEN
    RETURN NULL;
  END IF;
  SELECT o.lead_id INTO v_lead FROM orders o WHERE o.id = NEW.order_id;
  INSERT INTO notifications (employee_id, kind, lead_id, actor_employee_id)
  SELECT e.id, 'order_measured', v_lead, current_employee_id()
    FROM employees e
   WHERE e.role = 'production_executive'
     AND e.is_active
     AND COALESCE(e.is_test_account, false) = NEW.is_test
     AND NEW.business = ANY(e.businesses)
     AND e.id IS DISTINCT FROM current_employee_id();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS order_measurements_alert ON order_measurements;
CREATE TRIGGER order_measurements_alert AFTER INSERT ON order_measurements
  FOR EACH ROW EXECUTE FUNCTION order_measured_alert();

CREATE OR REPLACE FUNCTION order_docket_made_alert()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_lead integer;
BEGIN
  SELECT o.lead_id INTO v_lead FROM orders o WHERE o.id = NEW.order_id;
  -- The Production Executive's own "measurement is in" alert has done its job.
  UPDATE notifications SET seen_at = now()
   WHERE kind = 'order_measured' AND lead_id = v_lead AND seen_at IS NULL;

  IF coalesce(current_setting('app.skip_assignment_notifications', true), 'off') = 'on' THEN
    RETURN NULL;
  END IF;
  INSERT INTO notifications (employee_id, kind, lead_id, actor_employee_id)
  SELECT e.id, 'order_docket_made', v_lead, current_employee_id()
    FROM employees e
   WHERE e.role = 'estimation_executive'
     AND e.is_active
     AND COALESCE(e.is_test_account, false) = NEW.is_test
     AND NEW.business = ANY(e.businesses)
     AND e.id IS DISTINCT FROM current_employee_id();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS order_dockets_alert ON order_dockets;
CREATE TRIGGER order_dockets_alert AFTER INSERT ON order_dockets
  FOR EACH ROW EXECUTE FUNCTION order_docket_made_alert();


-- ------------------------------------------------------------
-- STEP 5: docket_queue() - the Production Executive's list
-- Order details and what the final measurement found. Nothing about the
-- client's number, the lead or any money (P14's rule, for her too).
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS docket_queue();
CREATE FUNCTION docket_queue()
RETURNS TABLE (
  order_id         integer,
  lead_id          integer,
  party_name       text,
  site_nickname    text,
  site_locality    text,
  site_house_no    text,
  site_area        text,
  office_territory text,
  owner_name       text,
  measured_on      date,
  windows          integer,
  frost_glass      boolean,
  exhaust_cut      boolean,
  remarks          text,
  measured_by      text,
  measured_in_at   timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.lead_id, p.name, s.nickname, s.locality, s.house_no, a.area_name,
         l.office_territory, ow.name,
         m.measured_on, m.windows, m.frost_glass, m.exhaust_cut, m.remarks, se.name, m.recorded_at
    FROM orders o
    JOIN order_measurements m ON m.order_id = o.id
    JOIN leads l              ON l.id = o.lead_id
    LEFT JOIN parties p       ON p.id = l.party_id
    LEFT JOIN employees ow    ON ow.id = l.owner_employee_id
    LEFT JOIN sites s         ON s.id = l.site_id
    LEFT JOIN areas a         ON a.id = s.area_id
    LEFT JOIN site_engineers se ON se.id = m.site_engineer_id
   WHERE o.business = 'tostem'
     AND current_employee_role() IN ('production_executive', 'owner')
     AND order_test_scope_ok(o.is_test)
     AND NOT EXISTS (SELECT 1 FROM order_dockets d WHERE d.order_id = o.id)
   ORDER BY m.recorded_at, o.id;
$$;

REVOKE EXECUTE ON FUNCTION docket_queue() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION docket_queue() TO authenticated;


-- ------------------------------------------------------------
-- STEP 6: orders_board() with the docket (a full re-creation of
-- migration_final_measurement.sql's function plus one column, `docket`)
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
-- MORE COLOURS, later (nothing else changes):
--   INSERT INTO docket_colours (name, sort_order) VALUES ('<NAME>', 5) ON CONFLICT (name) DO NOTHING;
--   UPDATE docket_colours SET is_active = false WHERE name = '<NAME>';   -- retire one
--
-- CHECKS (read-only) - run after the file:
--   SELECT column_name FROM information_schema.columns WHERE table_name = 'order_dockets' ORDER BY ordinal_position;
--   SELECT 'docket' = ANY (SELECT a.attname FROM pg_proc p, unnest(p.proargnames) a(attname) WHERE p.proname = 'orders_board');  -- true
-- The behavioural check is Schema/verify_production_docket.sql.
-- ------------------------------------------------------------
