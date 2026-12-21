-- ============================================================
-- VERIFY: migration_post_sales_step2.sql, as REAL sessions (POST-SALES.md §6,
-- Step 2 — the two documents and the first site visit)
--
-- Same shape as verify_post_sales.sql: switch to the `authenticated` role and
-- set the JWT's `sub` to a test login's Auth user id, so auth.uid(),
-- current_employee_id() and every policy evaluate exactly as in the app.
--
-- NOTHING IS SAVED. One DO block that ends by raising an error on purpose,
-- which rolls back every row it created, the switch it turned on, and the two
-- settings it borrowed (the test exec's coordinator, the BDM coordinator).
--
--   ► THE RED ERROR BOX IS THE REPORT. Read the PASS/FAIL lines in it. ◄
--
-- NEEDS: both post-sales migrations run; active TEST logins with Auth linked
-- for a sales_executive ('exec') and a sales_coordinator ('sc'). An owner
-- login is used for T15–T16, the test BDM for T17–T18, if there is one.
--
-- RUN: paste into the Supabase SQL Editor, press Run, copy the whole error
-- message back.
-- ============================================================

DO $verify$
DECLARE
  v_exec_id integer;  v_exec_uid uuid;
  v_sc_id   integer;  v_sc_uid   uuid;
  v_own_id  integer;  v_own_uid  uuid;
  v_bdm_id  integer;  v_bdm_uid  uuid;
  v_other_sc integer; v_other_uid uuid;   -- a coordinator not on this team

  v_client  integer;
  v_site    integer;
  v_lead    integer;
  v_lead_b  integer;   -- the BDM's own deal
  v_order   integer;
  v_order_b integer;
  v_eng     integer;
  v_o       orders;
  v_v       order_visits;
  v_int     integer;
  v_num     numeric;
  v_text    text;
  v_ok      boolean;
  v_rec     record;

  lines  text[] := ARRAY[]::text[];
  n_fail integer;
BEGIN
  -- ================= setup (as postgres) =================
  SELECT id, auth_user_id INTO v_exec_id, v_exec_uid FROM employees
   WHERE role = 'sales_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL
   ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_sc_id, v_sc_uid FROM employees
   WHERE role = 'sales_coordinator' AND is_test_account AND is_active AND auth_user_id IS NOT NULL
   ORDER BY id LIMIT 1;
  IF v_exec_id IS NULL OR v_sc_id IS NULL THEN
    RAISE EXCEPTION 'SETUP: need active TEST logins for a sales_executive and a sales_coordinator (is_test_account = true, Auth login linked).';
  END IF;
  SELECT id, auth_user_id INTO v_own_id, v_own_uid FROM employees
   WHERE role = 'owner' AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_bdm_id, v_bdm_uid FROM employees
   WHERE role = 'business_development_manager' AND is_test_account AND is_active AND auth_user_id IS NOT NULL
   ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_other_sc, v_other_uid FROM employees
   WHERE role = 'sales_coordinator' AND is_active AND auth_user_id IS NOT NULL AND id <> v_sc_id
   ORDER BY id LIMIT 1;
  SELECT id INTO v_eng FROM site_engineers WHERE is_active ORDER BY sort_order, id LIMIT 1;

  -- Borrowed, rolled back: the test exec reports to the test coordinator; the
  -- BDM coordinator is the test coordinator; the owner sees test data.
  UPDATE employees SET coordinator_id = v_sc_id WHERE id = v_exec_id;
  UPDATE post_sales_settings SET bdm_orders_coordinator_id = v_sc_id, live_from = now() - interval '1 minute';
  IF v_own_id IS NOT NULL THEN
    INSERT INTO employee_preferences (employee_id, show_test_accounts) VALUES (v_own_id, true)
    ON CONFLICT (employee_id) DO UPDATE SET show_test_accounts = true;
  END IF;

  INSERT INTO parties (party_type, name, mobile, created_by)
  VALUES ('client', 'Post-sales step 2 verify client', '9000000001', v_exec_id) RETURNING id INTO v_client;
  INSERT INTO sites (locality, discovered_by) VALUES ('Step 2 verify site', v_exec_id) RETURNING id INTO v_site;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type,
                     office_territory, current_stage)
  VALUES (v_site, v_client, v_exec_id, v_exec_id, 'scanning', 'ludhiana', 'negotiation')
  RETURNING id INTO v_lead;

  -- The exec marks it Won → an order + the coordinator's alert.
  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  UPDATE leads SET current_stage = 'won', order_value = 500000 WHERE id = v_lead;
  PERFORM set_config('role', 'none', true);
  SELECT id INTO v_order FROM orders WHERE lead_id = v_lead;

  -- ================= T01: the coordinator is told =================
  SELECT count(*) INTO v_int FROM notifications WHERE lead_id = v_lead AND kind = 'order_docs_due' AND employee_id = v_sc_id;
  SELECT count(*) INTO v_num FROM notifications WHERE lead_id = v_lead AND kind = 'order_docs_due';
  lines := lines || format('%s T01 Won → order_docs_due to the exec''s coordinator (%s of %s)',
    CASE WHEN v_order IS NOT NULL AND v_int = 1 AND v_num = 1 THEN 'PASS' ELSE 'FAIL' END, v_int, v_num);

  -- ================= T02–T03: the exec =================
  PERFORM set_config('role', 'authenticated', true);   -- still the exec
  v_ok := false;
  BEGIN
    PERFORM order_tick_document(v_order, 'joinery_details', true);
  EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
  END;
  lines := lines || format('%s T02 exec cannot tick a document', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  v_ok := false;
  BEGIN
    SELECT booking_amount INTO v_num FROM orders WHERE id = v_order;
  EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
  END;
  SELECT count(*) INTO v_int FROM orders WHERE id = v_order AND booking_recorded_at IS NULL;
  lines := lines || format('%s T03 exec reads the order''s progress (%s) but not the booking amount column (%s)',
    CASE WHEN v_ok AND v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int, v_ok);
  PERFORM set_config('role', 'none', true);

  -- ================= T04–T08: the coordinator, before the gate =================
  PERFORM set_config('request.jwt.claim.sub', v_sc_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sc_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);

  v_ok := false; v_text := NULL;
  BEGIN
    PERFORM order_set_first_visit(v_order, (now() AT TIME ZONE 'Asia/Kolkata')::date + 3, v_eng);
  EXCEPTION WHEN check_violation THEN v_ok := true; v_text := SQLERRM;
  END;
  lines := lines || format('%s T04 no visit before the gate (%s)', CASE WHEN v_ok AND v_text LIKE '%booking amount%' THEN 'PASS' ELSE 'FAIL' END, v_text);

  v_o := order_tick_document(v_order, 'joinery_details', true);
  lines := lines || format('%s T05 coordinator ticks Planned Joinery Details (by %s)',
    CASE WHEN v_o.joinery_details_received_at IS NOT NULL AND v_o.joinery_details_received_by = v_sc_id THEN 'PASS' ELSE 'FAIL' END,
    v_o.joinery_details_received_by);

  PERFORM order_tick_document(v_order, 'joinery_details', true);
  PERFORM set_config('role', 'none', true);   -- order_events is owner-only: count as admin
  SELECT count(*) INTO v_int FROM order_events WHERE order_id = v_order AND event = 'document_ticked';
  PERFORM set_config('role', 'authenticated', true);
  lines := lines || format('%s T06 ticking again changes nothing (%s event)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  v_o := order_tick_document(v_order, 'joinery_details', false);
  lines := lines || format('%s T07 untick before the visit works', CASE WHEN v_o.joinery_details_received_at IS NULL THEN 'PASS' ELSE 'FAIL' END);
  PERFORM order_tick_document(v_order, 'joinery_details', true);
  PERFORM order_tick_document(v_order, 'design_sheet', true);

  SELECT * INTO v_rec FROM coordinator_orders() WHERE order_id = v_order;
  lines := lines || format('%s T08 coordinator_orders() lists it (%s), mobile %s, amount hidden %s, can open lead %s',
    CASE WHEN v_rec.order_id IS NOT NULL AND v_rec.party_mobile = '9000000001' AND v_rec.booking_amount IS NULL AND v_rec.can_open_lead
         THEN 'PASS' ELSE 'FAIL' END,
    v_rec.order_id, v_rec.party_mobile, v_rec.booking_amount IS NULL, v_rec.can_open_lead);
  PERFORM set_config('role', 'none', true);

  -- The booking amount (as admin — the accountant's path is verify_post_sales.sql's).
  UPDATE orders SET booking_amount = 25000, booking_mode = 'upi', booking_recorded_at = now(), booking_recorded_by = v_sc_id
   WHERE id = v_order;

  -- ================= T09–T13: setting the first visit =================
  PERFORM set_config('role', 'authenticated', true);   -- the coordinator again
  v_ok := false;
  BEGIN
    PERFORM order_set_first_visit(v_order, (now() AT TIME ZONE 'Asia/Kolkata')::date - 1, v_eng);
  EXCEPTION WHEN check_violation THEN v_ok := true;
  END;
  lines := lines || format('%s T09 a day in the past is refused', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  v_ok := false;
  BEGIN
    PERFORM order_set_first_visit(v_order, (now() AT TIME ZONE 'Asia/Kolkata')::date + 3, -1);
  EXCEPTION WHEN check_violation THEN v_ok := true;
  END;
  lines := lines || format('%s T10 an engineer not on the list is refused', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  v_v := order_set_first_visit(v_order, (now() AT TIME ZONE 'Asia/Kolkata')::date + 3, v_eng);
  PERFORM set_config('role', 'none', true);   -- notifications are own-row: count as admin
  SELECT count(*) INTO v_int FROM notifications WHERE lead_id = v_lead AND kind = 'order_visit_set' AND employee_id = v_exec_id;
  PERFORM set_config('role', 'authenticated', true);
  lines := lines || format('%s T11 visit set: initial, planned, exec = lead owner %s, exec alerted (%s)',
    CASE WHEN v_v.kind = 'initial' AND v_v.status = 'planned' AND v_v.sales_exec_id = v_exec_id AND v_int = 1 THEN 'PASS' ELSE 'FAIL' END,
    v_v.sales_exec_id = v_exec_id, v_int);

  v_v := order_set_first_visit(v_order, (now() AT TIME ZONE 'Asia/Kolkata')::date + 5, v_eng);
  PERFORM set_config('role', 'none', true);
  SELECT count(*) INTO v_int FROM order_visits WHERE order_id = v_order;
  SELECT count(*) INTO v_num FROM notifications WHERE lead_id = v_lead AND kind = 'order_visit_set';
  PERFORM set_config('role', 'authenticated', true);
  lines := lines || format('%s T12 changing the date moves the same visit (%s rows) and alerts again (%s)',
    CASE WHEN v_int = 1 AND v_num = 2 AND v_v.changed_by = v_sc_id THEN 'PASS' ELSE 'FAIL' END, v_int, v_num);

  v_ok := false;
  BEGIN
    PERFORM order_tick_document(v_order, 'design_sheet', false);
  EXCEPTION WHEN check_violation THEN v_ok := true;
  END;
  lines := lines || format('%s T13 a document can''t be unticked once the visit is set', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);
  PERFORM set_config('role', 'none', true);

  -- ================= T14: the exec sees the visit =================
  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  SELECT count(*) INTO v_int FROM order_visits WHERE order_id = v_order;
  SELECT count(*) INTO v_num FROM site_engineers;
  lines := lines || format('%s T14 exec reads the visit (%s) and the engineer list (%s); coordinator_orders() gives them nothing',
    CASE WHEN v_int = 1 AND v_num >= 3 THEN 'PASS' ELSE 'FAIL' END, v_int, v_num);
  SELECT count(*) INTO v_int FROM coordinator_orders();
  IF v_int <> 0 THEN lines := lines || format('FAIL T14b exec got %s rows from coordinator_orders()', v_int); END IF;
  PERFORM set_config('role', 'none', true);

  -- ================= T15–T16: the owner =================
  IF v_own_id IS NULL THEN
    lines := lines || 'SKIP T15–T16 no owner login';
  ELSE
    PERFORM set_config('request.jwt.claim.sub', v_own_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_own_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    SELECT * INTO v_rec FROM coordinator_orders() WHERE order_id = v_order;
    lines := lines || format('%s T15 owner reads it with the amount (₹%s) and the visit (%s)',
      CASE WHEN v_rec.booking_amount = 25000 AND v_rec.visit_status = 'planned' THEN 'PASS' ELSE 'FAIL' END,
      v_rec.booking_amount, v_rec.visit_status);
    v_v := order_set_first_visit(v_order, (now() AT TIME ZONE 'Asia/Kolkata')::date + 6, v_eng);
    lines := lines || format('%s T16 owner can move the visit', CASE WHEN v_v.changed_by = v_own_id THEN 'PASS' ELSE 'FAIL' END);
    PERFORM set_config('role', 'none', true);
  END IF;

  -- ================= T17–T18: a BDM's own deal =================
  IF v_bdm_id IS NULL THEN
    lines := lines || 'SKIP T17–T18 no test BDM login';
  ELSE
    INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type,
                       office_territory, current_stage)
    VALUES (v_site, v_client, v_bdm_id, v_bdm_id, 'scanning', 'ludhiana', 'negotiation')
    RETURNING id INTO v_lead_b;
    -- As admin with no signed-in user, so the BDM's own triggers don't get in the way.
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claims', '', true);
    UPDATE leads SET current_stage = 'won', order_value = 100000 WHERE id = v_lead_b;
    SELECT id INTO v_order_b FROM orders WHERE lead_id = v_lead_b;
    SELECT count(*) INTO v_int FROM notifications WHERE lead_id = v_lead_b AND kind = 'order_docs_due' AND employee_id = v_sc_id;
    lines := lines || format('%s T17 a BDM''s deal → the BDM coordinator is told (%s)',
      CASE WHEN v_order_b IS NOT NULL AND v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

    PERFORM set_config('request.jwt.claim.sub', v_sc_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sc_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    v_o := order_tick_document(v_order_b, 'design_sheet', true);
    SELECT * INTO v_rec FROM coordinator_orders() WHERE order_id = v_order_b;
    lines := lines || format('%s T18 …who can tick it (%s) and sees it listed, without a way into the lead (can open %s)',
      CASE WHEN v_o.design_sheet_received_by = v_sc_id AND v_rec.order_id IS NOT NULL AND NOT v_rec.can_open_lead THEN 'PASS' ELSE 'FAIL' END,
      v_o.design_sheet_received_by = v_sc_id, v_rec.can_open_lead);
    PERFORM set_config('role', 'none', true);
  END IF;

  -- ================= T19: another coordinator =================
  IF v_other_sc IS NULL THEN
    lines := lines || 'SKIP T19 no second coordinator login';
  ELSE
    PERFORM set_config('request.jwt.claim.sub', v_other_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_other_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    v_ok := false;
    BEGIN
      PERFORM order_set_first_visit(v_order, (now() AT TIME ZONE 'Asia/Kolkata')::date + 4, v_eng);
    EXCEPTION WHEN insufficient_privilege OR no_data_found THEN v_ok := true;
    END;
    SELECT count(*) INTO v_int FROM coordinator_orders() WHERE order_id = v_order;
    lines := lines || format('%s T19 a coordinator off this team can''t act on it (%s) and doesn''t see it (%s)',
      CASE WHEN v_ok AND v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_ok, v_int);
    PERFORM set_config('role', 'none', true);
  END IF;

  -- ================= report (and roll everything back) =================
  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'POST-SALES STEP 2 VERIFY — % failed. Nothing was saved (this error rolls everything back).\n%',
    n_fail, array_to_string(lines, E'\n');
END
$verify$;
