-- ============================================================
-- MIGRATION: post-sales Step 2 — the two documents and the first site visit
-- (2026-12-21)
--
-- POST-SALES.md (repo root) §6 is the plan; P3, P4, P7, P8, P9, P15 the
-- owner's rulings this follows. In short:
--
--   * The order's coordinator ticks the two documents the exec hands over —
--     Planned Joinery Details and Design Sheet (P3). Who ticked and when is
--     recorded; a tick can be undone until the first visit is set.
--   * The coordinator is alerted on every win (P7) — 'order_docs_due'.
--   * Once BOTH documents are ticked AND the booking amount is recorded (P4),
--     the coordinator sets up the FIRST site visit: a date (owner's choice:
--     date only) and a site engineer from a fixed list (P8 — a name, no
--     login). The sales exec on that visit is the lead's owner, and is
--     alerted (P7) — 'order_visit_set'. Changing the date or the engineer
--     alerts them again.
--   * Who is "the order's coordinatodone whatr" (P9): the sales coordinator of the
--     lead's owner (employees.coordinator_id); for a BDM's own deal, the one
--     named in post_sales_settings.bdm_orders_coordinator_id (Harsimran
--     Kaur); for an owner's own deal, the owners. Any owner can act on any
--     order.
--   * Everyone who can open the lead sees the order's progress (owner's
--     choice) — but NOT the booking amount, its mode or note: those columns
--     are no longer granted to anyone on the table. The accountant and the
--     owner read the amount through accountant_orders() as before.
--
-- WHAT IS IN THIS FILE
--   STEP 1  post_sales_settings.bdm_orders_coordinator_id (= Harsimran Kaur)
--   STEP 2  site_engineers — the fixed list (Priyanshu, Vishal, Sunil)
--   STEP 3  orders: the two document ticks
--   STEP 4  order_visits — one row per visit (Step 3 adds what was found)
--   STEP 5  order_events: the new event kinds
--   STEP 6  notifications_kind_check + 'order_docs_due', 'order_visit_set'
--   STEP 7  who handles an order: order_handler_ok(), order_alert_recipients()
--   STEP 8  orders_from_won() re-created: + the coordinator's alert
--   STEP 9  the actions: order_tick_document(), order_set_first_visit()
--   STEP 10 coordinator_orders() — the Won orders page's read
--   STEP 11 grants + RLS (the money columns leave the table grant)
--
-- ⚠ DEPLOY ORDER — the app FIRST, then this file. STEP 11 takes the
-- booking-amount columns out of the table grant, and the build before this one
-- selects them on Booked orders (that page would fail with "permission denied
-- for column"). The new build selects none of them, and its new screens read
-- the functions here, failing soft (an error line, or nothing) until this runs.
-- Until the switch is on there is no order for any of it to act on.
--
-- ⚠ RE-RUN TRAPS
--   * STEP 8 re-creates orders_from_won(). Re-running migration_post_sales.sql
--     puts back the version without the coordinator's alert — re-run THIS file
--     straight after.
--   * STEP 6 re-creates notifications_kind_check. Re-running
--     migration_post_sales.sql or migration_rfq_desk.sql once an
--     'order_docs_due' / 'order_visit_set' row exists fails on that CHECK —
--     re-run THIS file straight after.
--   * STEP 11 re-grants the orders columns. Re-running
--     migration_post_sales.sql puts the full table grant back (the amount
--     readable by every sales role on their leads) — re-run THIS file after.
--
-- ORDER: after migration_post_sales.sql.
-- RUN: paste into the Supabase SQL Editor and Run. Safe to re-run. Then run
-- Schema/verify_post_sales_step2.sql and read its report.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- STEP 1: who handles a BDM's own deal (P9)
--
-- A BDM has no coordinator_id (validate_employee_role_assignment refuses
-- one), so the coordinator for their deals is named here. Set to Harsimran
-- Kaur by name — the block refuses to guess if the name matches no active
-- coordinator, or more than one. Change it later with
--   UPDATE post_sales_settings SET bdm_orders_coordinator_id = <employee id>;
-- ------------------------------------------------------------
ALTER TABLE post_sales_settings
  ADD COLUMN IF NOT EXISTS bdm_orders_coordinator_id INTEGER REFERENCES employees(id);

DO $set$
DECLARE
  v_ids integer[];
BEGIN
  IF (SELECT bdm_orders_coordinator_id FROM post_sales_settings) IS NOT NULL THEN
    RETURN;   -- already set (a re-run keeps whatever is there)
  END IF;
  SELECT array_agg(id) INTO v_ids FROM employees
   WHERE role = 'sales_coordinator' AND is_active AND NOT COALESCE(is_test_account, false)
     AND name ILIKE 'harsimran%';
  IF COALESCE(array_length(v_ids, 1), 0) <> 1 THEN
    RAISE EXCEPTION 'STEP 1: expected exactly one active sales coordinator named Harsimran…, found %. Set post_sales_settings.bdm_orders_coordinator_id by hand, then re-run.',
      COALESCE(array_length(v_ids, 1), 0);
  END IF;
  UPDATE post_sales_settings SET bdm_orders_coordinator_id = v_ids[1];
END;
$set$;


-- ------------------------------------------------------------
-- STEP 2: site engineers — names only, no login (P8)
--
-- A fixed list (owner's choice, 2026-12-21: "fixed for now"; changes go
-- through SQL until a screen is needed). is_active switches one off without
-- losing the visits they made.
--   INSERT INTO site_engineers (name, sort_order) VALUES ('…', 4);
--   UPDATE site_engineers SET is_active = false WHERE name = '…';
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS site_engineers (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  is_active   BOOLEAN NOT NULL DEFAULT true,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO site_engineers (name, sort_order) VALUES
  ('Priyanshu', 1), ('Vishal', 2), ('Sunil', 3)
ON CONFLICT (name) DO NOTHING;


-- ------------------------------------------------------------
-- STEP 3: the two document ticks (P3)
-- ------------------------------------------------------------
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS joinery_details_received_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS joinery_details_received_by INTEGER REFERENCES employees(id),
  ADD COLUMN IF NOT EXISTS design_sheet_received_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS design_sheet_received_by    INTEGER REFERENCES employees(id);


-- ------------------------------------------------------------
-- STEP 4: order_visits — one row per visit
--
-- kind: 'initial' (the first visit: the exec + a site engineer) or 'revisit'
-- (the engineer alone — Step 3). One live initial visit per order. A visit is
-- 'planned' until Step 3 records what was found ('done'); 'cancelled' keeps
-- the history. sales_exec_id is the lead's owner at the moment it was set.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_visits (
  id                SERIAL PRIMARY KEY,
  order_id          INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  business          TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform')),
  kind              TEXT NOT NULL CHECK (kind IN ('initial','revisit')),
  status            TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','done','cancelled')),
  planned_for       DATE NOT NULL,
  site_engineer_id  INTEGER NOT NULL REFERENCES site_engineers(id),
  sales_exec_id     INTEGER REFERENCES employees(id),
  is_test           BOOLEAN NOT NULL DEFAULT false,
  set_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  set_by            INTEGER REFERENCES employees(id),
  changed_at        TIMESTAMPTZ,
  changed_by        INTEGER REFERENCES employees(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_order_visits_order ON order_visits (order_id);
CREATE UNIQUE INDEX IF NOT EXISTS order_visits_one_initial
  ON order_visits (order_id) WHERE kind = 'initial' AND status <> 'cancelled';


-- ------------------------------------------------------------
-- STEP 5: order_events — the trail gains the documents and the visit
--
-- note carries what changed ("joinery_details", "2026-12-28 · Vishal").
-- ------------------------------------------------------------
ALTER TABLE order_events DROP CONSTRAINT IF EXISTS order_events_event_check;
ALTER TABLE order_events ADD CONSTRAINT order_events_event_check
  CHECK (event IN ('booking_recorded','booking_corrected',
                   'document_ticked','document_unticked',
                   'visit_set','visit_changed'));


-- ------------------------------------------------------------
-- STEP 6: the alert kinds (P7)
--   'order_docs_due'  — a deal was won → the order's coordinator (chase the
--                       two documents)
--   'order_visit_set' — the first visit was set or changed → the sales exec
-- migration_post_sales.sql's list plus two.
-- ------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('lead_assigned', 'lixil_lead_created',
                  'bdm_pool_lead', 'bdm_pool_nudge',
                  'bdm_lead_assigned', 'bdm_lead_won', 'bdm_lead_lost',
                  'rfq_new', 'rfq_approved', 'rfq_sent_back', 'rfq_bounced', 'rfq_quote_ready',
                  'order_won', 'order_docs_due', 'order_visit_set'));


-- ------------------------------------------------------------
-- STEP 7: who handles an order (P9)
--
-- order_handler_ok(lead) — may the caller tick documents and set visits on
--   this lead's order? Any owner; a sales coordinator when the lead's owner
--   reports to them, or the lead's owner is a BDM and they are the named BDM
--   coordinator. roles.js's canHandleOrders only decides who gets the page.
-- order_alert_recipients(lead) — who is told on Win: the lead owner's
--   coordinator; for a BDM's deal the named coordinator; for an owner's own
--   deal that owner. If none is found (an exec with no coordinator), every
--   active owner, so a win is never told to nobody. Same test kind as the
--   order.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_handler_ok(p_lead_id integer)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE current_employee_role()
    WHEN 'owner' THEN true
    WHEN 'sales_coordinator' THEN EXISTS (
      SELECT 1
        FROM leads l
        JOIN employees ow ON ow.id = l.owner_employee_id
       WHERE l.id = p_lead_id
         AND (ow.coordinator_id = current_employee_id()
              OR (ow.role = 'business_development_manager'
                  AND current_employee_id() = (SELECT s.bdm_orders_coordinator_id FROM post_sales_settings s)))
    )
    ELSE false
  END;
$$;

CREATE OR REPLACE FUNCTION order_alert_recipients(p_lead_id integer, p_is_test boolean)
RETURNS SETOF integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ow      employees;
  v_who   integer;
BEGIN
  SELECT e.* INTO ow FROM leads l JOIN employees e ON e.id = l.owner_employee_id WHERE l.id = p_lead_id;
  IF FOUND THEN
    v_who := CASE
      WHEN ow.role = 'owner' THEN ow.id
      WHEN ow.role = 'business_development_manager' THEN (SELECT s.bdm_orders_coordinator_id FROM post_sales_settings s)
      ELSE ow.coordinator_id
    END;
  END IF;

  IF v_who IS NOT NULL AND EXISTS (
       SELECT 1 FROM employees e
        WHERE e.id = v_who AND e.is_active AND COALESCE(e.is_test_account, false) = p_is_test) THEN
    RETURN NEXT v_who;
    RETURN;
  END IF;

  RETURN QUERY
    SELECT e.id FROM employees e
     WHERE e.role = 'owner' AND e.is_active AND COALESCE(e.is_test_account, false) = p_is_test;
END;
$$;


-- ------------------------------------------------------------
-- STEP 8: orders_from_won() — migration_post_sales.sql's body, plus the
-- coordinator's 'order_docs_due' alert. Whoever pressed Won is not told
-- about their own action.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION orders_from_won()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  skip_notify boolean := coalesce(current_setting('app.skip_assignment_notifications', true), 'off') = 'on';
  actor_id    integer := current_employee_id();
  v_order_id  integer;
  v_is_test   boolean;
BEGIN
  IF NEW.current_stage IS DISTINCT FROM 'won'
     OR OLD.current_stage IS NOT DISTINCT FROM 'won'
     OR NEW.business <> 'tostem'
     OR NOT post_sales_is_live() THEN
    RETURN NULL;
  END IF;

  v_is_test := COALESCE((SELECT e.is_test_account FROM employees e WHERE e.id = NEW.owner_employee_id), false);

  INSERT INTO orders (lead_id, business, won_at, won_by, is_test)
  VALUES (NEW.id, NEW.business, now(), actor_id, v_is_test)
  ON CONFLICT (lead_id) DO NOTHING
  RETURNING id INTO v_order_id;

  IF v_order_id IS NULL OR skip_notify THEN
    RETURN NULL;
  END IF;

  INSERT INTO notifications (employee_id, kind, lead_id, actor_employee_id)
  SELECT e.id, 'order_won', NEW.id, actor_id
    FROM employees e
   WHERE e.role = 'accountant'
     AND e.is_active
     AND COALESCE(e.is_test_account, false) = v_is_test
     AND 'tostem' = ANY(e.businesses);

  INSERT INTO notifications (employee_id, kind, lead_id, actor_employee_id)
  SELECT r.id, 'order_docs_due', NEW.id, actor_id
    FROM order_alert_recipients(NEW.id, v_is_test) AS r(id)
   WHERE r.id IS DISTINCT FROM actor_id;

  RETURN NULL;
END;
$$;


-- ------------------------------------------------------------
-- STEP 9: the actions — SECURITY DEFINER, the only writers
--
-- order_tick_document(order, 'joinery_details' | 'design_sheet', received)
--   The order's coordinator or an owner. Ticking an already-ticked document
--   (or unticking an unticked one) changes nothing. Unticking is refused once
--   the first visit is set — the visit was set on the strength of it.
--
-- order_set_first_visit(order, date, site engineer)
--   Sets the first visit, or changes the date / engineer of a planned one.
--   Refused until P4 holds (both documents + the booking amount), for a day
--   before today (IST), for an engineer not on the active list, and once the
--   visit is recorded as done. The exec is the lead's owner; they are alerted
--   on set and on every change (not if they made it themselves).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_tick_document(
  p_order_id integer,
  p_document text,
  p_received boolean
)
RETURNS orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o      orders;
  v_was  timestamptz;
BEGIN
  IF p_document IS NULL OR p_document NOT IN ('joinery_details', 'design_sheet') THEN
    RAISE EXCEPTION 'Unknown document.' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT order_handler_ok(o.lead_id) THEN
    RAISE EXCEPTION 'Only the order''s sales coordinator or an owner can tick its documents.' USING ERRCODE = '42501';
  END IF;

  v_was := CASE p_document WHEN 'joinery_details' THEN o.joinery_details_received_at ELSE o.design_sheet_received_at END;
  IF (COALESCE(p_received, false) AND v_was IS NOT NULL) OR (NOT COALESCE(p_received, false) AND v_was IS NULL) THEN
    RETURN o;   -- already as asked
  END IF;

  IF NOT COALESCE(p_received, false) AND EXISTS (
       SELECT 1 FROM order_visits v WHERE v.order_id = o.id AND v.kind = 'initial' AND v.status <> 'cancelled') THEN
    RAISE EXCEPTION 'The first visit is already set, so this document can''t be unticked.' USING ERRCODE = 'check_violation';
  END IF;

  IF p_document = 'joinery_details' THEN
    UPDATE orders
       SET joinery_details_received_at = CASE WHEN p_received THEN now() END,
           joinery_details_received_by = CASE WHEN p_received THEN current_employee_id() END,
           updated_at = now()
     WHERE id = o.id RETURNING * INTO o;
  ELSE
    UPDATE orders
       SET design_sheet_received_at = CASE WHEN p_received THEN now() END,
           design_sheet_received_by = CASE WHEN p_received THEN current_employee_id() END,
           updated_at = now()
     WHERE id = o.id RETURNING * INTO o;
  END IF;

  INSERT INTO order_events (order_id, event, note, is_test, created_by)
  VALUES (o.id, CASE WHEN p_received THEN 'document_ticked' ELSE 'document_unticked' END,
          p_document, o.is_test, current_employee_id());

  RETURN o;
END;
$$;

CREATE OR REPLACE FUNCTION order_set_first_visit(
  p_order_id         integer,
  p_planned_for      date,
  p_site_engineer_id integer
)
RETURNS order_visits
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o        orders;
  v        order_visits;
  v_exec   integer;
  v_eng    text;
  v_today  date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_missing text[] := ARRAY[]::text[];
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT order_handler_ok(o.lead_id) THEN
    RAISE EXCEPTION 'Only the order''s sales coordinator or an owner can set up its site visit.' USING ERRCODE = '42501';
  END IF;

  IF o.booking_recorded_at IS NULL THEN v_missing := v_missing || 'the booking amount'::text; END IF;
  IF o.joinery_details_received_at IS NULL THEN v_missing := v_missing || 'the Planned Joinery Details'::text; END IF;
  IF o.design_sheet_received_at IS NULL THEN v_missing := v_missing || 'the Design Sheet'::text; END IF;
  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'The first visit can be set once these are in: %.', array_to_string(v_missing, ', ')
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_planned_for IS NULL OR p_planned_for < v_today THEN
    RAISE EXCEPTION 'Pick today or a later day for the visit.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT e.name INTO v_eng FROM site_engineers e WHERE e.id = p_site_engineer_id AND e.is_active;
  IF v_eng IS NULL THEN
    RAISE EXCEPTION 'Pick a site engineer from the list.' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v FROM order_visits
   WHERE order_id = o.id AND kind = 'initial' AND status <> 'cancelled'
   FOR UPDATE;

  IF FOUND THEN
    IF v.status = 'done' THEN
      RAISE EXCEPTION 'The first visit has already been made; it can''t be moved.' USING ERRCODE = 'check_violation';
    END IF;
    IF v.planned_for = p_planned_for AND v.site_engineer_id = p_site_engineer_id THEN
      RETURN v;   -- nothing changed
    END IF;
    UPDATE order_visits
       SET planned_for = p_planned_for,
           site_engineer_id = p_site_engineer_id,
           changed_at = now(),
           changed_by = current_employee_id()
     WHERE id = v.id RETURNING * INTO v;
    INSERT INTO order_events (order_id, event, note, is_test, created_by)
    VALUES (o.id, 'visit_changed', format('%s · %s', p_planned_for, v_eng), o.is_test, current_employee_id());
  ELSE
    SELECT l.owner_employee_id INTO v_exec FROM leads l WHERE l.id = o.lead_id;
    INSERT INTO order_visits (order_id, business, kind, status, planned_for, site_engineer_id,
                              sales_exec_id, is_test, set_at, set_by)
    VALUES (o.id, o.business, 'initial', 'planned', p_planned_for, p_site_engineer_id,
            v_exec, o.is_test, now(), current_employee_id())
    RETURNING * INTO v;
    INSERT INTO order_events (order_id, event, note, is_test, created_by)
    VALUES (o.id, 'visit_set', format('%s · %s', p_planned_for, v_eng), o.is_test, current_employee_id());
  END IF;

  IF v.sales_exec_id IS NOT NULL
     AND v.sales_exec_id IS DISTINCT FROM current_employee_id()
     AND coalesce(current_setting('app.skip_assignment_notifications', true), 'off') <> 'on' THEN
    INSERT INTO notifications (employee_id, kind, lead_id, actor_employee_id)
    VALUES (v.sales_exec_id, 'order_visit_set', o.lead_id, current_employee_id());
  END IF;

  RETURN v;
END;
$$;


-- ------------------------------------------------------------
-- STEP 10: coordinator_orders() — the Won orders page (owner + coordinators)
--
-- Every order the caller handles (order_handler_ok), with what the page needs
-- to work without opening the lead: the client's name and mobile, the site
-- (address + area) — a BDM deal's coordinator can't open the lead, since no
-- policy reaches it — the lead's current order value, the owner, the token's
-- DATE (the amount to an owner only), the two ticks and the first visit.
-- can_open_lead says whether the caller's own RLS reaches the lead page.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION coordinator_orders()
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
  is_test                      boolean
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
         -- COALESCE: a BDM has no coordinator_id, and NULL = id is NULL, not false.
         (current_employee_role() = 'owner' OR COALESCE(ow.coordinator_id = current_employee_id(), false)),
         o.is_test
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
   WHERE COALESCE(current_employee_role(), '') IN ('owner', 'sales_coordinator')
     AND o.business = 'tostem'
     AND order_test_scope_ok(o.is_test)
     AND order_handler_ok(o.lead_id)
   ORDER BY o.won_at DESC, o.id DESC;
$$;


-- ------------------------------------------------------------
-- STEP 11: grants + RLS
--
-- orders: the table grant becomes COLUMN grants, leaving out booking_amount,
-- booking_mode and booking_note — so the lead page can say "received on
-- 21 Dec" to everyone who opens the lead (owner's choice) without the amount
-- reaching an exec. The row policies are migration_post_sales.sql's,
-- unchanged. accountant_orders() / coordinator_orders() (SECURITY DEFINER)
-- still return the amount to whom they should.
--
-- order_visits: readable wherever its order is (the subquery runs under the
-- caller's own orders RLS), plus hide_test_accounts and business_scope.
-- site_engineers: every active employee reads the list; nobody writes it.
-- ------------------------------------------------------------
REVOKE ALL ON orders FROM anon, authenticated;
GRANT SELECT (id, lead_id, business, won_at, won_by, is_test,
              booking_recorded_at, booking_recorded_by, booking_corrected_at,
              joinery_details_received_at, joinery_details_received_by,
              design_sheet_received_at, design_sheet_received_by,
              created_at, updated_at)
  ON orders TO authenticated;
GRANT SELECT ON orders TO service_role;

REVOKE ALL ON order_visits, site_engineers FROM anon, authenticated;
GRANT SELECT ON order_visits, site_engineers TO authenticated;
GRANT SELECT ON order_visits, site_engineers TO service_role;
REVOKE ALL ON SEQUENCE order_visits_id_seq, site_engineers_id_seq FROM anon, authenticated;

ALTER TABLE order_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_engineers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order_visits_select" ON order_visits;
CREATE POLICY "order_visits_select" ON order_visits FOR SELECT TO authenticated
  USING (order_id IN (SELECT o.id FROM orders o));

DROP POLICY IF EXISTS hide_test_accounts ON order_visits;
CREATE POLICY hide_test_accounts ON order_visits AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT viewer_sees_test_data()) OR NOT is_test);

DROP POLICY IF EXISTS business_scope ON order_visits;
CREATE POLICY business_scope ON order_visits AS RESTRICTIVE FOR SELECT TO authenticated
  USING (business = ANY((SELECT visible_businesses())::text[]));

DROP POLICY IF EXISTS "site_engineers_select" ON site_engineers;
CREATE POLICY "site_engineers_select" ON site_engineers FOR SELECT TO authenticated
  USING ((SELECT current_employee_id()) IS NOT NULL);

REVOKE EXECUTE ON FUNCTION
  order_handler_ok(integer),
  order_alert_recipients(integer, boolean),
  order_tick_document(integer, text, boolean),
  order_set_first_visit(integer, date, integer),
  coordinator_orders()
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  order_handler_ok(integer),
  order_tick_document(integer, text, boolean),
  order_set_first_visit(integer, date, integer),
  coordinator_orders()
TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------
-- CHECKS (read-only) — run after the file:
--   SELECT bdm_orders_coordinator_id, (SELECT name FROM employees WHERE id = bdm_orders_coordinator_id) FROM post_sales_settings; -- Harsimran Kaur
--   SELECT name, is_active FROM site_engineers ORDER BY sort_order;                                    -- Priyanshu, Vishal, Sunil
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'notifications_kind_check';  -- ends in 'order_visit_set'
--   SELECT has_column_privilege('authenticated', 'orders', 'booking_amount', 'SELECT');              -- false
--   SELECT has_column_privilege('authenticated', 'orders', 'booking_recorded_at', 'SELECT');         -- true
--   SELECT position('order_docs_due' IN pg_get_functiondef('orders_from_won()'::regprocedure)) > 0;  -- true
-- ------------------------------------------------------------
