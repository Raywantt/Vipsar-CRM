-- ============================================================
-- MIGRATION: post-sales Step 1 — Won → token → Booked orders (2026-12-21)
--
-- POST-SALES.md (repo root) is the plan; §2 holds the owner's rulings (P1–P14)
-- and §4 this step. In short:
--
--   * A new role, `accountant` (Jaspreet Kaur).
--   * When a TOSTEM lead is marked Won while the switch is on, the CRM opens
--     an ORDER for it and alerts every active accountant ('order_won').
--   * The accountant records ONE booking amount (token): amount, payment
--     mode, note. The CRM stamps the date and time (P2). Only an owner can
--     correct it afterwards (P13).
--   * Once the token is in, the order is "booked" and the Estimation
--     Executive can read it — and its lead page, read-only, the same cut-down
--     page she has for RFQs (widened desk_lead_ids()).
--   * The accountant reads order DETAILS ONLY (P14): through
--     accountant_orders(), never the lead row itself.
--   * The order value is never stored on the order: it is always the lead's
--     current leads.order_value (P12 — the final quotation keeps changing
--     until dispatch).
--
-- WHAT IS IN THIS FILE
--   STEP 1  employees_role_check + 'accountant'
--   STEP 2  post_sales_settings — the on/off switch (live_from NULL = off)
--   STEP 3  orders + order_events
--   STEP 4  notifications_kind_check + 'order_won'
--   STEP 5  orders_from_won() — the trigger on leads that opens an order
--   STEP 6  the two actions: order_record_booking(), order_correct_booking()
--   STEP 7  accountant_orders() — the accountant's read
--   STEP 8  desk_lead_ids() — the Estimation Executive also reads booked
--           orders' leads
--   STEP 9  RLS + grants
--
-- THE SWITCH. Nothing fires until the owner turns it on, on launch day, once
-- the screens exist:
--     UPDATE post_sales_settings SET live_from = now();
-- and off again with
--     UPDATE post_sales_settings SET live_from = NULL;
-- Only deals won AFTER live_from get an order (P5).
--
-- ⚠ RE-RUN TRAPS (the CLAUDE.md "later files silently revert earlier ones"
-- rule):
--   * STEP 1 re-creates employees_role_check. Re-running
--     migration_bdm_role.sql or migration_rfq_desk_roles.sql once an
--     accountant exists FAILS on that CHECK — re-run THIS file straight after.
--   * STEP 4 re-creates notifications_kind_check. Re-running
--     migration_rfq_desk.sql (or any older file that defines it) once an
--     'order_won' row exists fails — re-run THIS file straight after.
--   * STEP 8 re-creates desk_lead_ids(). Re-running migration_rfq_desk.sql or
--     migration_rfq_desk_in_process.sql drops the booked-orders branch —
--     re-run THIS file straight after.
--
-- ORDER: after migration_rfq_desk_in_process.sql and migration_business_lines.sql.
-- Run it BEFORE the deploy that carries orderQueries.js (the app reads
-- these functions). Until the switch is on it changes nothing anyone sees.
--
-- RUN: paste into the Supabase SQL Editor and Run. Safe to re-run. Then run
-- Schema/verify_post_sales.sql and read its report.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- STEP 1: the role
--
-- validate_employee_role_assignment() needs no change: it already refuses a
-- coordinator_id or manager_id on any role but exec/manager, so an accountant
-- can neither report to anyone nor be reported to. Every existing policy
-- keys on "own data or owner role", and an accountant owns nothing, so the
-- role by itself reads nothing.
-- ------------------------------------------------------------
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_role_check;
ALTER TABLE employees ADD CONSTRAINT employees_role_check
  CHECK (role IN ('owner','sales_executive','sales_coordinator','sales_manager',
                  'business_development_manager',
                  'production_executive','estimation_executive',
                  'accountant'));


-- ------------------------------------------------------------
-- STEP 2: the switch
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS post_sales_settings (
  id         BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  live_from  TIMESTAMPTZ
);
INSERT INTO post_sales_settings (id, live_from) VALUES (true, NULL)
ON CONFLICT (id) DO NOTHING;

REVOKE ALL ON post_sales_settings FROM anon, authenticated;
GRANT SELECT ON post_sales_settings TO authenticated, service_role;
ALTER TABLE post_sales_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "post_sales_settings_select" ON post_sales_settings;
CREATE POLICY "post_sales_settings_select" ON post_sales_settings FOR SELECT TO authenticated
  USING (true);

CREATE OR REPLACE FUNCTION post_sales_is_live()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT live_from IS NOT NULL AND live_from <= now() FROM post_sales_settings), false);
$$;


-- ------------------------------------------------------------
-- STEP 3: orders + order_events
--
-- One order per lead (lead_id UNIQUE). A won deal is never reopened (P11),
-- so an order never closes or moves; if a lead ever does leave Won, its order
-- simply stays.
--
-- NO order value column, on purpose (P12): every read joins the lead's
-- current order_value.
--
-- is_test follows the lead owner's is_test_account at the moment the order
-- opens, like rfqs.is_test: test orders reach test accountants only, and are
-- hidden from everyone else by hide_test_accounts.
--
-- business is always 'tostem' today (Seaform has no post-sales flow — see
-- POST-SALES.md). The column and its business_scope policy exist so a
-- Seaform tab reads nothing, the same way every other lead table works.
--
-- order_events is the money trail: every token recorded or corrected, with
-- the figures as they were at that moment. Append-only, written only by the
-- STEP 6 functions.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
  id                    SERIAL PRIMARY KEY,
  lead_id               INTEGER NOT NULL UNIQUE REFERENCES leads(id) ON DELETE CASCADE,
  business              TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform')),
  won_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  won_by                INTEGER REFERENCES employees(id),
  is_test               BOOLEAN NOT NULL DEFAULT false,

  booking_amount        NUMERIC(14,2) CHECK (booking_amount IS NULL OR booking_amount > 0),
  booking_mode          TEXT CHECK (booking_mode IS NULL OR booking_mode IN ('cash','cheque','upi','bank_transfer')),
  booking_note          TEXT,
  booking_recorded_at   TIMESTAMPTZ,
  booking_recorded_by   INTEGER REFERENCES employees(id),
  booking_corrected_at  TIMESTAMPTZ,
  booking_corrected_by  INTEGER REFERENCES employees(id),

  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- A recorded token is all three facts or none.
  CONSTRAINT orders_booking_complete CHECK (
    (booking_recorded_at IS NULL AND booking_amount IS NULL AND booking_mode IS NULL AND booking_recorded_by IS NULL)
    OR (booking_recorded_at IS NOT NULL AND booking_amount IS NOT NULL AND booking_mode IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_orders_booked ON orders (booking_recorded_at) WHERE booking_recorded_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_waiting ON orders (won_at) WHERE booking_recorded_at IS NULL;

CREATE TABLE IF NOT EXISTS order_events (
  id            SERIAL PRIMARY KEY,
  order_id      INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  event         TEXT NOT NULL CHECK (event IN ('booking_recorded','booking_corrected')),
  amount        NUMERIC(14,2),
  mode          TEXT,
  note          TEXT,
  is_test       BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by    INTEGER REFERENCES employees(id)
);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events (order_id);


-- ------------------------------------------------------------
-- STEP 4: the alert kind
--
-- 'order_won' — a deal was won → every active accountant (P7). The push text
-- names the client, the order value and the day (send-followup-reminders,
-- assignmentPayload). The list is migration_rfq_desk.sql's plus one.
-- ------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('lead_assigned', 'lixil_lead_created',
                  'bdm_pool_lead', 'bdm_pool_nudge',
                  'bdm_lead_assigned', 'bdm_lead_won', 'bdm_lead_lost',
                  'rfq_new', 'rfq_approved', 'rfq_sent_back', 'rfq_bounced', 'rfq_quote_ready',
                  'order_won'));


-- ------------------------------------------------------------
-- STEP 5: Won → an order
--
-- A trigger on leads, not app code: Won is written from Lead Detail's stage
-- chips, the quick-actions sheet and hand-written SQL, and the first call site
-- anyone forgot would be a deal the accountant never hears of. AFTER UPDATE,
-- because LeadStageSection writes the stage and the order value in that one
-- UPDATE (the stage_history row comes after it), so the alert can read the
-- figure.
--
-- Fires only when: the switch is on, the lead is Tostem, the stage has just
-- BECOME won, and the lead has no order yet (re-running a Won never makes a
-- second one; the correction prompt writes order_value only, not the stage).
-- app.skip_assignment_notifications suppresses the alert, not the order.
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

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS orders_from_won ON leads;
CREATE TRIGGER orders_from_won
  AFTER UPDATE OF current_stage ON leads
  FOR EACH ROW
  EXECUTE FUNCTION orders_from_won();


-- ------------------------------------------------------------
-- STEP 6: the two actions
--
-- SECURITY DEFINER, so they are the only way to write an order (the table
-- grants nothing). Each re-checks the role itself; roles.js's
-- canRecordBooking / canCorrectBooking mirror these and only decide which
-- controls are offered.
--
--   order_record_booking  — accountant or owner, ONCE per order. A second call
--                           is refused: a correction is the owner's (P13).
--   order_correct_booking — owner only, on an order whose token is already
--                           recorded. booking_recorded_at stays the original
--                           moment the money was recorded; the correction gets
--                           its own stamp.
--
-- Test scope: an accountant acts on orders of her own kind (test ↔ test); an
-- owner on real orders, or test ones with Profile → Test accounts on.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_test_scope_ok(p_is_test boolean)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN current_employee_role() = 'accountant' THEN p_is_test = my_is_test_account()
    ELSE (NOT p_is_test) OR viewer_sees_test_data()
  END;
$$;

CREATE OR REPLACE FUNCTION order_check_booking_input(p_amount numeric, p_mode text)
RETURNS void
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Enter the booking amount (more than ₹0).' USING ERRCODE = 'check_violation';
  END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('cash','cheque','upi','bank_transfer') THEN
    RAISE EXCEPTION 'Pick how it was paid: cash, cheque, UPI or bank transfer.' USING ERRCODE = 'check_violation';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION order_record_booking(
  p_order_id integer,
  p_amount   numeric,
  p_mode     text,
  p_note     text DEFAULT NULL
)
RETURNS orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
BEGIN
  IF COALESCE(current_employee_role(), '') NOT IN ('accountant', 'owner') THEN
    RAISE EXCEPTION 'Only the accountant or an owner can record a booking amount.' USING ERRCODE = '42501';
  END IF;
  PERFORM order_check_booking_input(p_amount, p_mode);

  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF o.booking_recorded_at IS NOT NULL THEN
    RAISE EXCEPTION 'The booking amount for this order is already recorded. Only an owner can correct it.'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE orders
     SET booking_amount      = round(p_amount, 2),
         booking_mode        = p_mode,
         booking_note        = NULLIF(btrim(p_note), ''),
         booking_recorded_at = now(),
         booking_recorded_by = current_employee_id(),
         updated_at          = now()
   WHERE id = o.id
  RETURNING * INTO o;

  INSERT INTO order_events (order_id, event, amount, mode, note, is_test, created_by)
  VALUES (o.id, 'booking_recorded', o.booking_amount, o.booking_mode, o.booking_note, o.is_test, current_employee_id());

  RETURN o;
END;
$$;

CREATE OR REPLACE FUNCTION order_correct_booking(
  p_order_id integer,
  p_amount   numeric,
  p_mode     text,
  p_note     text DEFAULT NULL
)
RETURNS orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
BEGIN
  IF COALESCE(current_employee_role(), '') <> 'owner' THEN
    RAISE EXCEPTION 'Only an owner can correct a recorded booking amount.' USING ERRCODE = '42501';
  END IF;
  PERFORM order_check_booking_input(p_amount, p_mode);

  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF o.booking_recorded_at IS NULL THEN
    RAISE EXCEPTION 'No booking amount has been recorded on this order yet — record it instead.'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE orders
     SET booking_amount       = round(p_amount, 2),
         booking_mode         = p_mode,
         booking_note         = NULLIF(btrim(p_note), ''),
         booking_corrected_at = now(),
         booking_corrected_by = current_employee_id(),
         updated_at           = now()
   WHERE id = o.id
  RETURNING * INTO o;

  INSERT INTO order_events (order_id, event, amount, mode, note, is_test, created_by)
  VALUES (o.id, 'booking_corrected', o.booking_amount, o.booking_mode, o.booking_note, o.is_test, current_employee_id());

  RETURN o;
END;
$$;


-- ------------------------------------------------------------
-- STEP 7: the accountant's read — order details only (P14)
--
-- She has no policy on leads, parties or sites, so she can't open a lead
-- page or read a client's number. This function hands her exactly the facts
-- of an order: which client (the naming fields leadName.js needs, so every
-- screen names the lead the same way), the lead's CURRENT order value (P12),
-- when it was won and by whom it is owned, and the token. No phone numbers,
-- no notes from the lead.
--
-- Also callable by an owner (who covers for her on leave, and corrects).
-- Anyone else gets nothing. Newest won first.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION accountant_orders()
RETURNS TABLE (
  order_id              integer,
  lead_id               integer,
  party_name            text,
  site_nickname         text,
  site_locality         text,
  site_house_no         text,
  office_territory      text,
  order_value           numeric,
  won_at                timestamptz,
  owner_employee_id     integer,
  owner_name            text,
  booking_amount        numeric,
  booking_mode          text,
  booking_note          text,
  booking_recorded_at   timestamptz,
  booking_recorded_by   text,
  booking_corrected_at  timestamptz,
  booking_corrected_by  text,
  is_test               boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.lead_id,
         p.name, s.nickname, s.locality, s.house_no,
         l.office_territory,
         l.order_value,
         o.won_at,
         l.owner_employee_id, ow.name,
         o.booking_amount, o.booking_mode, o.booking_note,
         o.booking_recorded_at, rb.name,
         o.booking_corrected_at, cb.name,
         o.is_test
    FROM orders o
    JOIN leads l            ON l.id = o.lead_id
    LEFT JOIN parties p     ON p.id = l.party_id
    LEFT JOIN sites s       ON s.id = l.site_id
    LEFT JOIN employees ow  ON ow.id = l.owner_employee_id
    LEFT JOIN employees rb  ON rb.id = o.booking_recorded_by
    LEFT JOIN employees cb  ON cb.id = o.booking_corrected_by
   WHERE COALESCE(current_employee_role(), '') IN ('accountant', 'owner')
     AND order_test_scope_ok(o.is_test)
     AND o.business = 'tostem'
   ORDER BY o.won_at DESC, o.id DESC;
$$;


-- ------------------------------------------------------------
-- STEP 8: desk_lead_ids() — booked orders reach the Estimation Executive
--
-- VERBATIM migration_rfq_desk_in_process.sql's body, plus the last UNION
-- branch: a lead whose order has its token recorded (P6). Every desk_select
-- policy (leads, sites, parties, site_contacts, stage_history) reads this, so
-- she gets the same read-only page she has for RFQs — no activities, remarks
-- or follow-ups (owner's choice, 2026-12-21).
-- ------------------------------------------------------------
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
      -- Estimation Executive: a booked order (token recorded) — POST-SALES.md.
      SELECT o.lead_id FROM orders o, me
       WHERE me.role = 'estimation_executive'
         AND o.is_test = me.is_test
         AND o.booking_recorded_at IS NOT NULL
    ) x;
$$;


-- ------------------------------------------------------------
-- STEP 9: RLS + grants
--
-- orders SELECT:
--   * Estimation Executive — booked orders of her own test kind (her Booked
--     orders screen reads the table, then the lead through desk_select).
--   * Every sales role — the orders on leads they can already see (the
--     subquery runs under their own leads RLS: a rep their own, a coordinator
--     their team's, the owner all). So the lead page can later say "token
--     received".
--   * The accountant has NO table policy on purpose: accountant_orders() is
--     her only read (P14).
-- order_events SELECT: the owner only (the money trail).
-- Plus hide_test_accounts and business_scope (restrictive) on both, like
-- every other lead table.
--
-- REVOKE ALL first: rls_policies.sql's ALTER DEFAULT PRIVILEGES and
-- Supabase's baseline would otherwise leave new tables broadly writable.
-- ------------------------------------------------------------
REVOKE ALL ON orders, order_events FROM anon, authenticated;
GRANT SELECT ON orders, order_events TO authenticated;
GRANT SELECT ON orders, order_events TO service_role;
REVOKE ALL ON SEQUENCE orders_id_seq, order_events_id_seq FROM anon, authenticated;

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "orders_estimation_select" ON orders;
CREATE POLICY "orders_estimation_select" ON orders FOR SELECT TO authenticated USING (
  (SELECT current_employee_role()) = 'estimation_executive'
  AND booking_recorded_at IS NOT NULL
  AND is_test = (SELECT my_is_test_account())
);

DROP POLICY IF EXISTS "orders_lead_select" ON orders;
CREATE POLICY "orders_lead_select" ON orders FOR SELECT TO authenticated USING (
  (SELECT current_employee_role()) IN ('owner','sales_executive','sales_coordinator','sales_manager','business_development_manager')
  AND lead_id IN (SELECT l.id FROM leads l)
);

DROP POLICY IF EXISTS hide_test_accounts ON orders;
CREATE POLICY hide_test_accounts ON orders AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT viewer_sees_test_data()) OR NOT is_test);

DROP POLICY IF EXISTS business_scope ON orders;
CREATE POLICY business_scope ON orders AS RESTRICTIVE FOR SELECT TO authenticated
  USING (business = ANY((SELECT visible_businesses())::text[]));

DROP POLICY IF EXISTS "order_events_owner_select" ON order_events;
CREATE POLICY "order_events_owner_select" ON order_events FOR SELECT TO authenticated USING (
  (SELECT current_employee_role()) = 'owner'
);

DROP POLICY IF EXISTS hide_test_accounts ON order_events;
CREATE POLICY hide_test_accounts ON order_events AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT viewer_sees_test_data()) OR NOT is_test);

-- Functions are executable by PUBLIC by default.
REVOKE EXECUTE ON FUNCTION
  order_record_booking(integer, numeric, text, text),
  order_correct_booking(integer, numeric, text, text),
  accountant_orders(),
  order_test_scope_ok(boolean),
  order_check_booking_input(numeric, text),
  post_sales_is_live(),
  desk_lead_ids()
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  order_record_booking(integer, numeric, text, text),
  order_correct_booking(integer, numeric, text, text),
  accountant_orders(),
  order_test_scope_ok(boolean),
  post_sales_is_live(),
  desk_lead_ids()
TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------
-- CHECKS (read-only) — run after the file:
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'employees_role_check';      -- 8 roles
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'notifications_kind_check';  -- ends in 'order_won'
--   SELECT * FROM post_sales_settings;                                                                -- live_from NULL until launch
--   SELECT tgname FROM pg_trigger WHERE tgname = 'orders_from_won';                                   -- one row
--   SELECT polname FROM pg_policy WHERE polrelid = 'orders'::regclass ORDER BY 1;                     -- 4 policies
--   SELECT position('booking_recorded_at' IN pg_get_functiondef('desk_lead_ids()'::regprocedure)) > 0; -- true
-- ------------------------------------------------------------
