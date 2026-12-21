-- ============================================================
-- MIGRATION: post-sales Step 3 — the site visit log, and the journey on the
-- lead page (2026-12-21)
--
-- POST-SALES.md (repo root) §6 is the plan; P4, P15, P20, P25-P27 the rulings
-- this follows. In short:
--
--   * Every visit is one row. The first is the exec + a site engineer (Step 2);
--     after that the engineer goes alone, as often as the site needs.
--   * The order's coordinator (or an owner) records what each visit found:
--     the site stage, whether the civil work is ready, points the client must
--     correct, whether it is ready for final measurement, remarks. The stage
--     found is also written to the lead's site (P20).
--   * A site that is not ready needs a next visit (a date and an engineer),
--     or "not known yet - the client will call".
--   * Nobody is alerted by a later visit (the exec sees it on the lead page).
--   * P27: the coordinator named for BDM deals may OPEN the lead page of a
--     BDM's won deal that has an order, and nothing else. This is done with a
--     function, NOT a policy on leads, on purpose: a policy would also put
--     those deals in the coordinator's All Leads, Search and booked figures.
--
-- WHAT IS IN THIS FILE
--   STEP 1  order_visits: the outcome columns + a visit number
--   STEP 2  order_events: the new event kind
--   STEP 3  order_record_visit(), order_set_next_visit()
--   STEP 4  coordinator_orders() re-created: + the visit facts its lists need
--   STEP 5  BDM-deal coordinator: bdm_order_lead_ids(), bdm_order_lead(), and
--           one SELECT policy on orders
--   STEP 6  grants
--
-- DEPLOY ORDER - RUN THIS FIRST, then deploy the app. The new app reads the new
-- columns, and a missing column fails the whole read. The app live today is
-- unaffected: nothing here is removed or renamed.
--
-- RE-RUN TRAPS
--   * STEP 4 replaces migration_post_sales_step2.sql's coordinator_orders().
--     Re-running that file puts the old one back - re-run THIS file after.
--   * STEP 2 re-creates order_events_event_check. Re-running step 2's file once
--     a 'visit_recorded' row exists fails on that CHECK - re-run THIS after.
--
-- ORDER: after migration_post_sales_step2.sql.
-- RUN: paste into the Supabase SQL Editor and Run. Safe to re-run. Then run
-- Schema/verify_post_sales_step3.sql and read its report.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- STEP 1: what a visit found
--
-- site_stage_found mirrors SITE_STAGE_OPTIONS (src/lib/siteStageOptions.js)
-- and civil_ready mirrors CIVIL_READY_OPTIONS (src/lib/orders.js);
-- ordersStep3.test.js reads this file to keep both in step. A 'done' visit
-- must carry the four facts the coordinator is always asked for.
-- ------------------------------------------------------------
ALTER TABLE order_visits
  ADD COLUMN IF NOT EXISTS visit_no              INTEGER,
  ADD COLUMN IF NOT EXISTS done_on               DATE,
  ADD COLUMN IF NOT EXISTS recorded_at           TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS recorded_by           INTEGER REFERENCES employees(id),
  ADD COLUMN IF NOT EXISTS site_stage_found      TEXT,
  ADD COLUMN IF NOT EXISTS civil_ready           TEXT,
  ADD COLUMN IF NOT EXISTS points_to_fix         TEXT,
  ADD COLUMN IF NOT EXISTS ready_for_measurement BOOLEAN,
  ADD COLUMN IF NOT EXISTS remarks               TEXT,
  ADD COLUMN IF NOT EXISTS next_visit_unknown    BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE order_visits DROP CONSTRAINT IF EXISTS order_visits_stage_check;
ALTER TABLE order_visits ADD CONSTRAINT order_visits_stage_check
  CHECK (site_stage_found IS NULL OR site_stage_found IN ('DPC','FF Slab','SF Slab','Plaster','Flooring'));

ALTER TABLE order_visits DROP CONSTRAINT IF EXISTS order_visits_civil_check;
ALTER TABLE order_visits ADD CONSTRAINT order_visits_civil_check
  CHECK (civil_ready IS NULL OR civil_ready IN ('yes','partial','no'));

ALTER TABLE order_visits DROP CONSTRAINT IF EXISTS order_visits_done_complete;
ALTER TABLE order_visits ADD CONSTRAINT order_visits_done_complete
  CHECK (status <> 'done' OR (done_on IS NOT NULL AND site_stage_found IS NOT NULL
                              AND civil_ready IS NOT NULL AND ready_for_measurement IS NOT NULL));

-- Number the visits already there (the first visits Step 2 set).
UPDATE order_visits v
   SET visit_no = n.n
  FROM (SELECT id, row_number() OVER (PARTITION BY order_id ORDER BY created_at, id) AS n FROM order_visits) n
 WHERE n.id = v.id AND v.visit_no IS NULL;

CREATE OR REPLACE FUNCTION order_visit_number()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.visit_no IS NULL THEN
    NEW.visit_no := COALESCE((SELECT max(v.visit_no) FROM order_visits v WHERE v.order_id = NEW.order_id), 0) + 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS order_visit_number ON order_visits;
CREATE TRIGGER order_visit_number BEFORE INSERT ON order_visits
  FOR EACH ROW EXECUTE FUNCTION order_visit_number();

CREATE UNIQUE INDEX IF NOT EXISTS order_visits_number ON order_visits (order_id, visit_no);
-- One visit waiting to be made per order.
CREATE UNIQUE INDEX IF NOT EXISTS order_visits_one_planned ON order_visits (order_id) WHERE status = 'planned';


-- ------------------------------------------------------------
-- STEP 2: the trail
-- ------------------------------------------------------------
ALTER TABLE order_events DROP CONSTRAINT IF EXISTS order_events_event_check;
ALTER TABLE order_events ADD CONSTRAINT order_events_event_check
  CHECK (event IN ('booking_recorded','booking_corrected',
                   'document_ticked','document_unticked',
                   'visit_set','visit_changed','visit_recorded'));


-- ------------------------------------------------------------
-- STEP 3: the actions - SECURITY DEFINER, the only writers
--
-- order_record_visit(order, planned visit or NULL, date, engineer, stage,
--                    civil ready, points, ready for measurement, remarks,
--                    next date, next engineer, next not known)
--   The order's coordinator or an owner. With a planned visit, p_visit_id names
--   it; without one (an unplanned visit), p_visit_id is NULL. Refused: before
--   the gate (P4); a date in the future; a planned visit already recorded;
--   a new one while another is still planned; a site that is not ready with
--   neither a next visit nor "not known yet".
--
-- order_set_next_visit(order, date, engineer)
--   Plans (or moves) the visit after the last recorded one. The first visit is
--   order_set_first_visit()'s (Step 2), which alerts the exec; this alerts
--   nobody.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_record_visit(
  p_order_id         integer,
  p_visit_id         integer,
  p_done_on          date,
  p_site_engineer_id integer,
  p_site_stage       text,
  p_civil_ready      text,
  p_points           text,
  p_ready            boolean,
  p_remarks          text,
  p_next_date        date,
  p_next_engineer_id integer,
  p_next_unknown     boolean
)
RETURNS order_visits
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o          orders;
  v          order_visits;
  v_planned  order_visits;
  v_today    date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_eng      text;
  v_site     integer;
  v_exec     integer;
  v_initial  boolean;
  v_missing  text[] := ARRAY[]::text[];
  v_ready    boolean := COALESCE(p_ready, false);
  v_unknown  boolean := COALESCE(p_next_unknown, false);
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT order_handler_ok(o.lead_id) THEN
    RAISE EXCEPTION 'Only the order''s sales coordinator or an owner can record its site visits.' USING ERRCODE = '42501';
  END IF;

  IF o.booking_recorded_at IS NULL THEN v_missing := v_missing || 'the booking amount'::text; END IF;
  IF o.joinery_details_received_at IS NULL THEN v_missing := v_missing || 'the Planned Joinery Details'::text; END IF;
  IF o.design_sheet_received_at IS NULL THEN v_missing := v_missing || 'the Design Sheet'::text; END IF;
  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'A visit can be recorded once these are in: %.', array_to_string(v_missing, ', ')
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_done_on IS NULL OR p_done_on > v_today THEN
    RAISE EXCEPTION 'Pick the day the visit happened - today or earlier.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_site_stage IS NULL OR p_site_stage NOT IN ('DPC','FF Slab','SF Slab','Plaster','Flooring') THEN
    RAISE EXCEPTION 'Pick the site stage found.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_civil_ready IS NULL OR p_civil_ready NOT IN ('yes','partial','no') THEN
    RAISE EXCEPTION 'Say whether the civil work is ready.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_ready IS NULL THEN
    RAISE EXCEPTION 'Say whether the site is ready for final measurement.' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_planned FROM order_visits
   WHERE order_id = o.id AND status = 'planned'
   FOR UPDATE;

  IF p_visit_id IS NOT NULL THEN
    IF v_planned.id IS DISTINCT FROM p_visit_id THEN
      RAISE EXCEPTION 'That visit has already been recorded or moved. Reload and try again.' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF v_planned.id IS NOT NULL THEN
    RAISE EXCEPTION 'A visit is already planned - record that one.' USING ERRCODE = 'check_violation';
  END IF;

  SELECT e.name INTO v_eng FROM site_engineers e
   WHERE e.id = p_site_engineer_id
     AND (e.is_active OR e.id = v_planned.site_engineer_id);
  IF v_eng IS NULL THEN
    RAISE EXCEPTION 'Pick a site engineer from the list.' USING ERRCODE = 'check_violation';
  END IF;

  IF NOT v_ready AND NOT v_unknown THEN
    IF p_next_date IS NULL OR p_next_date < v_today
       OR NOT EXISTS (SELECT 1 FROM site_engineers e WHERE e.id = p_next_engineer_id AND e.is_active) THEN
      RAISE EXCEPTION 'The site isn''t ready - set the next visit (a date from today and a site engineer), or mark it not known yet.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  SELECT l.site_id, l.owner_employee_id INTO v_site, v_exec FROM leads l WHERE l.id = o.lead_id;

  IF v_planned.id IS NOT NULL THEN
    UPDATE order_visits
       SET status = 'done', done_on = p_done_on, site_engineer_id = p_site_engineer_id,
           recorded_at = now(), recorded_by = current_employee_id(),
           site_stage_found = p_site_stage, civil_ready = p_civil_ready,
           points_to_fix = NULLIF(btrim(p_points), ''), ready_for_measurement = v_ready,
           remarks = NULLIF(btrim(p_remarks), ''), next_visit_unknown = (NOT v_ready AND v_unknown)
     WHERE id = v_planned.id
    RETURNING * INTO v;
  ELSE
    v_initial := NOT EXISTS (SELECT 1 FROM order_visits x
                              WHERE x.order_id = o.id AND x.kind = 'initial' AND x.status <> 'cancelled');
    INSERT INTO order_visits (order_id, business, kind, status, planned_for, done_on, site_engineer_id,
                              sales_exec_id, is_test, set_at, set_by, recorded_at, recorded_by,
                              site_stage_found, civil_ready, points_to_fix, ready_for_measurement,
                              remarks, next_visit_unknown)
    VALUES (o.id, o.business, CASE WHEN v_initial THEN 'initial' ELSE 'revisit' END, 'done', p_done_on,
            p_done_on, p_site_engineer_id, CASE WHEN v_initial THEN v_exec END, o.is_test, now(),
            current_employee_id(), now(), current_employee_id(), p_site_stage, p_civil_ready,
            NULLIF(btrim(p_points), ''), v_ready, NULLIF(btrim(p_remarks), ''), (NOT v_ready AND v_unknown))
    RETURNING * INTO v;
  END IF;

  INSERT INTO order_events (order_id, event, note, is_test, created_by)
  VALUES (o.id, 'visit_recorded', format('%s · %s · %s', p_done_on, v_eng, p_site_stage), o.is_test, current_employee_id());

  -- The stage found becomes the lead's site stage (P20), unless a LATER visit
  -- has already said something newer.
  IF v_site IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM order_visits x
        WHERE x.order_id = o.id AND x.status = 'done' AND x.id <> v.id AND x.done_on > p_done_on) THEN
    UPDATE sites SET site_stage = p_site_stage WHERE id = v_site AND site_stage IS DISTINCT FROM p_site_stage;
  END IF;

  IF NOT v_ready AND NOT v_unknown THEN
    INSERT INTO order_visits (order_id, business, kind, status, planned_for, site_engineer_id, is_test, set_at, set_by)
    VALUES (o.id, o.business, 'revisit', 'planned', p_next_date, p_next_engineer_id, o.is_test, now(), current_employee_id());
    INSERT INTO order_events (order_id, event, note, is_test, created_by)
    SELECT o.id, 'visit_set', format('%s · %s', p_next_date, e.name), o.is_test, current_employee_id()
      FROM site_engineers e WHERE e.id = p_next_engineer_id;
  END IF;

  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION order_set_next_visit(
  p_order_id         integer,
  p_planned_for      date,
  p_site_engineer_id integer
)
RETURNS order_visits
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o        orders;
  v        order_visits;
  v_eng    text;
  v_today  date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT order_handler_ok(o.lead_id) THEN
    RAISE EXCEPTION 'Only the order''s sales coordinator or an owner can plan its site visits.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM order_visits x WHERE x.order_id = o.id AND x.status = 'done') THEN
    RAISE EXCEPTION 'Record the first visit before planning the next one.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_planned_for IS NULL OR p_planned_for < v_today THEN
    RAISE EXCEPTION 'Pick today or a later day for the visit.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT e.name INTO v_eng FROM site_engineers e WHERE e.id = p_site_engineer_id AND e.is_active;
  IF v_eng IS NULL THEN
    RAISE EXCEPTION 'Pick a site engineer from the list.' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v FROM order_visits WHERE order_id = o.id AND status = 'planned' FOR UPDATE;
  IF FOUND THEN
    IF v.planned_for = p_planned_for AND v.site_engineer_id = p_site_engineer_id THEN
      RETURN v;
    END IF;
    UPDATE order_visits
       SET planned_for = p_planned_for, site_engineer_id = p_site_engineer_id,
           changed_at = now(), changed_by = current_employee_id()
     WHERE id = v.id RETURNING * INTO v;
    INSERT INTO order_events (order_id, event, note, is_test, created_by)
    VALUES (o.id, 'visit_changed', format('%s · %s', p_planned_for, v_eng), o.is_test, current_employee_id());
  ELSE
    INSERT INTO order_visits (order_id, business, kind, status, planned_for, site_engineer_id, is_test, set_at, set_by)
    VALUES (o.id, o.business, 'revisit', 'planned', p_planned_for, p_site_engineer_id, o.is_test, now(), current_employee_id())
    RETURNING * INTO v;
    INSERT INTO order_events (order_id, event, note, is_test, created_by)
    VALUES (o.id, 'visit_set', format('%s · %s', p_planned_for, v_eng), o.is_test, current_employee_id());
    UPDATE order_visits SET next_visit_unknown = false
     WHERE order_id = o.id AND status = 'done' AND next_visit_unknown;
  END IF;

  RETURN v;
END;
$$;


-- ------------------------------------------------------------
-- STEP 4: coordinator_orders() - Step 2's columns (the FIRST visit, unchanged),
-- plus what the four lists need: how many visits are done, what the last one
-- said, and the visit still planned. can_open_lead is now true for every
-- handler (P27). A new OUT column list needs a DROP first.
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS coordinator_orders();
CREATE FUNCTION coordinator_orders()
RETURNS TABLE (
  order_id                     integer,
  lead_id                      integer,
  party_name                   text,
  party_mobile                 text,
  site_nickname                text,
  site_locality                text,
  site_house_no                text,
  site_area                    text,
  office_territory             text,
  order_value                  numeric,
  won_at                       timestamptz,
  owner_employee_id            integer,
  owner_name                   text,
  booking_recorded_at          timestamptz,
  booking_amount               numeric,
  joinery_details_received_at  timestamptz,
  joinery_details_received_by  text,
  design_sheet_received_at     timestamptz,
  design_sheet_received_by     text,
  visit_id                     integer,
  visit_status                 text,
  visit_planned_for            date,
  visit_engineer_id            integer,
  visit_engineer_name          text,
  visit_exec_name              text,
  visit_set_at                 timestamptz,
  visit_set_by                 text,
  visit_changed_at             timestamptz,
  can_open_lead                boolean,
  is_test                      boolean,
  visits_done                  integer,
  last_done_on                 date,
  last_ready                   boolean,
  next_visit_unknown           boolean,
  planned_visit_id             integer,
  planned_visit_no             integer,
  planned_for                  date,
  planned_engineer_name        text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.lead_id,
         p.name, p.mobile,
         s.nickname, s.locality, s.house_no, a.area_name,
         l.office_territory,
         l.order_value,
         o.won_at,
         l.owner_employee_id, ow.name,
         o.booking_recorded_at,
         CASE WHEN current_employee_role() = 'owner' THEN o.booking_amount END,
         o.joinery_details_received_at, jd.name,
         o.design_sheet_received_at, ds.name,
         v.id, v.status, v.planned_for, v.site_engineer_id, se.name, vx.name,
         v.set_at, vs.name, v.changed_at,
         true,
         o.is_test,
         (SELECT count(*)::integer FROM order_visits d WHERE d.order_id = o.id AND d.status = 'done'),
         last.done_on, last.ready_for_measurement, COALESCE(last.next_visit_unknown, false),
         pv.id, pv.visit_no, pv.planned_for, pe.name
    FROM orders o
    JOIN leads l            ON l.id = o.lead_id
    LEFT JOIN parties p     ON p.id = l.party_id
    LEFT JOIN sites s       ON s.id = l.site_id
    LEFT JOIN areas a       ON a.id = s.area_id
    LEFT JOIN employees ow  ON ow.id = l.owner_employee_id
    LEFT JOIN employees jd  ON jd.id = o.joinery_details_received_by
    LEFT JOIN employees ds  ON ds.id = o.design_sheet_received_by
    LEFT JOIN order_visits v ON v.order_id = o.id AND v.kind = 'initial' AND v.status <> 'cancelled'
    LEFT JOIN site_engineers se ON se.id = v.site_engineer_id
    LEFT JOIN employees vx  ON vx.id = v.sales_exec_id
    LEFT JOIN employees vs  ON vs.id = v.set_by
    LEFT JOIN LATERAL (
      SELECT d.done_on, d.ready_for_measurement, d.next_visit_unknown
        FROM order_visits d
       WHERE d.order_id = o.id AND d.status = 'done'
       ORDER BY d.done_on DESC, d.visit_no DESC
       LIMIT 1
    ) last ON true
    LEFT JOIN order_visits pv ON pv.order_id = o.id AND pv.status = 'planned'
    LEFT JOIN site_engineers pe ON pe.id = pv.site_engineer_id
   WHERE COALESCE(current_employee_role(), '') IN ('owner', 'sales_coordinator')
     AND o.business = 'tostem'
     AND order_test_scope_ok(o.is_test)
     AND order_handler_ok(o.lead_id)
   ORDER BY o.won_at DESC, o.id DESC;
$$;


-- ------------------------------------------------------------
-- STEP 5: the BDM-deals coordinator opens a BDM won deal's lead (P27)
--
-- bdm_order_lead_ids() - the lead ids: only for the coordinator named in
--   post_sales_settings.bdm_orders_coordinator_id, only Tostem orders whose
--   lead is owned by a business development manager, in the caller's test
--   scope. Empty for everyone else.
-- bdm_order_lead(lead) - the read-only lead page's data in one answer, in the
--   same shape the page's own reads return (src/lib/leadDetailQueries.js):
--   the lead, its parties, site, site contacts and stage history. No
--   activities, remarks, follow-ups or RFQs. NULL for anyone not allowed.
-- One SELECT policy on orders, so the "After the win" section reads the order
-- the usual way (order_visits follows its order's visibility).
-- NOTHING is granted on leads, parties or sites.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION bdm_order_lead_ids()
RETURNS integer[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(array_agg(o.lead_id), '{}')
    FROM orders o
    JOIN leads l      ON l.id = o.lead_id
    JOIN employees ow ON ow.id = l.owner_employee_id
   WHERE current_employee_role() = 'sales_coordinator'
     AND current_employee_id() = (SELECT s.bdm_orders_coordinator_id FROM post_sales_settings s)
     AND o.business = 'tostem'
     AND ow.role = 'business_development_manager'
     AND order_test_scope_ok(o.is_test);
$$;

CREATE OR REPLACE FUNCTION bdm_order_lead(p_lead_id integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l leads;
BEGIN
  IF p_lead_id IS NULL OR NOT COALESCE(p_lead_id = ANY(bdm_order_lead_ids()), false) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO l FROM leads WHERE id = p_lead_id;

  RETURN jsonb_build_object(
    'lead', to_jsonb(l) || jsonb_build_object(
      'employees', (SELECT jsonb_build_object('name', e.name, 'office_location', e.office_location) FROM employees e WHERE e.id = l.owner_employee_id),
      'created_by', (SELECT jsonb_build_object('name', e.name, 'role', e.role) FROM employees e WHERE e.id = l.created_by_employee_id),
      'bdm', (SELECT jsonb_build_object('name', e.name) FROM employees e WHERE e.id = l.bdm_employee_id)
    ),
    'party', (SELECT to_jsonb(p) FROM parties p WHERE p.id = l.party_id),
    'otherParty', (SELECT to_jsonb(p) FROM parties p WHERE p.id = l.other_party_id),
    'referrerParty', (SELECT to_jsonb(p) FROM parties p WHERE p.id = l.referred_by_party_id),
    'site', (SELECT to_jsonb(s) FROM sites s WHERE s.id = l.site_id),
    'siteContacts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'role', c.role, 'party_id', c.party_id,
                                          'parties', jsonb_build_object('name', p.name, 'party_type', p.party_type))
                       ORDER BY c.id)
        FROM site_contacts c LEFT JOIN parties p ON p.id = c.party_id
       WHERE c.site_id = l.site_id), '[]'::jsonb),
    'stageHistory', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', h.id, 'stage', h.stage, 'changed_at', h.changed_at, 'changed_by', h.changed_by,
                                          'employees', CASE WHEN e.id IS NULL THEN NULL ELSE jsonb_build_object('name', e.name) END)
                       ORDER BY h.changed_at, h.id)
        FROM stage_history h LEFT JOIN employees e ON e.id = h.changed_by
       WHERE h.lead_id = p_lead_id), '[]'::jsonb)
  );
END;
$$;

DROP POLICY IF EXISTS "orders_bdm_coordinator_select" ON orders;
CREATE POLICY "orders_bdm_coordinator_select" ON orders FOR SELECT TO authenticated USING (
  (SELECT current_employee_role()) = 'sales_coordinator'
  AND lead_id = ANY((SELECT bdm_order_lead_ids())::integer[])
);


-- ------------------------------------------------------------
-- STEP 6: grants
-- ------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION
  order_visit_number(),
  order_record_visit(integer, integer, date, integer, text, text, text, boolean, text, date, integer, boolean),
  order_set_next_visit(integer, date, integer),
  coordinator_orders(),
  bdm_order_lead_ids(),
  bdm_order_lead(integer)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  order_record_visit(integer, integer, date, integer, text, text, text, boolean, text, date, integer, boolean),
  order_set_next_visit(integer, date, integer),
  coordinator_orders(),
  bdm_order_lead_ids(),
  bdm_order_lead(integer)
TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------
-- CHECKS (read-only) - run after the file:
--   SELECT column_name FROM information_schema.columns WHERE table_name = 'order_visits' ORDER BY ordinal_position;  -- ends in next_visit_unknown
--   SELECT polname FROM pg_policy WHERE polrelid = 'orders'::regclass ORDER BY 1;                                   -- 5 policies
--   SELECT position('planned_for' IN pg_get_functiondef('coordinator_orders()'::regprocedure)) > 0;                   -- true
-- ------------------------------------------------------------
