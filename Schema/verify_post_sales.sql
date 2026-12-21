-- ============================================================
-- VERIFY: migration_post_sales.sql, as REAL sessions (POST-SALES.md Step 1)
--
-- A behavioural test of every Step 1 rule, run as the test logins the way
-- verify_rfq_desk.sql does it: switch to the `authenticated` role and set
-- the JWT's `sub` to that person's Auth user id, so auth.uid(),
-- current_employee_id() and every policy evaluate exactly as in the app.
--
-- THE ACCOUNTANT IS BORROWED. There is no test accountant login yet, so
-- inside this block the test Production Executive ('production-exec') is
-- turned into an accountant for the length of the test. Everything is rolled
-- back at the end, so her role is left exactly as it was.
--
-- NOTHING IS SAVED. One DO block that ends by raising an error on purpose,
-- which rolls back every row it created and the switch it turned on.
--
--   ► THE RED ERROR BOX IS THE REPORT. Read the PASS/FAIL lines in it. ◄
--
-- NEEDS: migration_post_sales.sql run; active TEST logins with Auth linked
-- for a sales_executive ('exec'), a production_executive ('production-exec')
-- and an estimation_executive ('estimation-exec'). An owner login is used for
-- T18–T20 if there is one.
--
-- RUN: paste into the Supabase SQL Editor, press Run, copy the whole error
-- message back.
-- ============================================================

DO $verify$
DECLARE
  v_exec_id integer;  v_exec_uid uuid;
  v_acc_id  integer;  v_acc_uid  uuid;   -- the borrowed test accountant
  v_ee_id   integer;  v_ee_uid   uuid;
  v_own_id  integer;  v_own_uid  uuid;

  v_client  integer;
  v_site    integer;
  v_lead_off integer;   -- won while the switch is off
  v_lead    integer;    -- won while it is on
  v_lead_sf integer;    -- a Seaform lead
  v_order   integer;
  v_o       orders;
  v_int     integer;
  v_num     numeric;
  v_text    text;
  v_ok      boolean;

  lines  text[] := ARRAY[]::text[];
  n_fail integer;
BEGIN
  -- ================= setup (as postgres) =================
  SELECT id, auth_user_id INTO v_exec_id, v_exec_uid FROM employees
   WHERE role = 'sales_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL
   ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_acc_id, v_acc_uid FROM employees
   WHERE role = 'production_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL
   ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_ee_id, v_ee_uid FROM employees
   WHERE role = 'estimation_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL
   ORDER BY id LIMIT 1;
  IF v_exec_id IS NULL OR v_acc_id IS NULL OR v_ee_id IS NULL THEN
    RAISE EXCEPTION 'SETUP: need active TEST logins for a sales_executive, a production_executive and an estimation_executive (is_test_account = true, Auth login linked).';
  END IF;
  SELECT id, auth_user_id INTO v_own_id, v_own_uid FROM employees
   WHERE role = 'owner' AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;

  -- Borrow the test production-exec as the accountant (rolled back).
  UPDATE employees SET role = 'accountant' WHERE id = v_acc_id;

  -- The owner sees test data for T18–T20 (rolled back).
  IF v_own_id IS NOT NULL THEN
    INSERT INTO employee_preferences (employee_id, show_test_accounts) VALUES (v_own_id, true)
    ON CONFLICT (employee_id) DO UPDATE SET show_test_accounts = true;
  END IF;

  INSERT INTO parties (party_type, name, created_by)
  VALUES ('client', 'Post-sales verify client', v_exec_id) RETURNING id INTO v_client;
  INSERT INTO sites (locality, discovered_by) VALUES ('Post-sales verify site', v_exec_id) RETURNING id INTO v_site;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type,
                     office_territory, current_stage)
  VALUES (v_site, v_client, v_exec_id, v_exec_id, 'scanning', 'ludhiana', 'negotiation')
  RETURNING id INTO v_lead_off;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type,
                     office_territory, current_stage)
  VALUES (v_site, v_client, v_exec_id, v_exec_id, 'scanning', 'ludhiana', 'negotiation')
  RETURNING id INTO v_lead;

  -- ================= T01: switch OFF → no order =================
  UPDATE post_sales_settings SET live_from = NULL;
  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  UPDATE leads SET current_stage = 'won', order_value = 400000 WHERE id = v_lead_off;
  PERFORM set_config('role', 'none', true);
  SELECT count(*) INTO v_int FROM orders WHERE lead_id = v_lead_off;
  lines := lines || format('%s T01 switch off: a won deal opens no order (%s)',
    CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);

  -- ================= T02–T04: switch ON → an order + the alert =================
  UPDATE post_sales_settings SET live_from = now() - interval '1 minute';
  PERFORM set_config('role', 'authenticated', true);   -- still the exec
  UPDATE leads SET current_stage = 'won', order_value = 500000 WHERE id = v_lead;
  PERFORM set_config('role', 'none', true);
  SELECT * INTO v_o FROM orders WHERE lead_id = v_lead;
  v_order := v_o.id;
  lines := lines || format('%s T02 switch on: the exec marking Won opens one order (id %s, test %s, won_by exec %s, no token %s)',
    CASE WHEN v_order IS NOT NULL AND v_o.is_test AND v_o.won_by = v_exec_id AND v_o.booking_recorded_at IS NULL
         THEN 'PASS' ELSE 'FAIL' END,
    v_order, v_o.is_test, v_o.won_by = v_exec_id, v_o.booking_recorded_at IS NULL);

  SELECT count(*) INTO v_int FROM notifications WHERE lead_id = v_lead AND kind = 'order_won' AND employee_id = v_acc_id;
  SELECT count(*) INTO v_num FROM notifications n JOIN employees e ON e.id = n.employee_id
   WHERE n.lead_id = v_lead AND n.kind = 'order_won' AND NOT e.is_test_account;
  lines := lines || format('%s T03 order_won → the test accountant (%s), no real accountant (%s)',
    CASE WHEN v_int = 1 AND v_num = 0 THEN 'PASS' ELSE 'FAIL' END, v_int, v_num);

  -- Correcting the order value (no stage change) opens no second order.
  PERFORM set_config('role', 'authenticated', true);
  UPDATE leads SET order_value = 600000 WHERE id = v_lead;
  PERFORM set_config('role', 'none', true);
  SELECT count(*) INTO v_int FROM orders WHERE lead_id = v_lead;
  SELECT count(*) INTO v_num FROM notifications WHERE lead_id = v_lead AND kind = 'order_won';
  lines := lines || format('%s T04 a later order-value change opens no second order (%s) and no second alert (%s)',
    CASE WHEN v_int = 1 AND v_num = 1 THEN 'PASS' ELSE 'FAIL' END, v_int, v_num);

  -- ================= T05–T07: the exec =================
  PERFORM set_config('role', 'authenticated', true);
  v_ok := false;
  BEGIN
    UPDATE orders SET booking_amount = 1 WHERE id = v_order;
    GET DIAGNOSTICS v_int = ROW_COUNT;
    v_ok := v_int = 0;
  EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
  END;
  lines := lines || format('%s T05 exec cannot write orders directly', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  v_ok := false;
  BEGIN
    PERFORM order_record_booking(v_order, 25000, 'upi', 'from exec');
  EXCEPTION WHEN insufficient_privilege THEN v_ok := true; v_text := SQLERRM;
  END;
  lines := lines || format('%s T06 exec cannot record the token (%s)', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END, v_text);

  SELECT count(*) INTO v_int FROM orders WHERE id = v_order;
  lines := lines || format('%s T07 exec reads the order on their own lead (%s)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);
  PERFORM set_config('role', 'none', true);

  -- ================= T08: estimation before the token =================
  PERFORM set_config('request.jwt.claim.sub', v_ee_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ee_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  SELECT count(*) INTO v_int FROM orders WHERE id = v_order;
  SELECT count(*) INTO v_num FROM leads WHERE id = v_lead;
  lines := lines || format('%s T08 estimation-exec sees neither the unbooked order (%s) nor its lead (%s)',
    CASE WHEN v_int = 0 AND v_num = 0 THEN 'PASS' ELSE 'FAIL' END, v_int, v_num);
  PERFORM set_config('role', 'none', true);

  -- ================= T09–T15: the accountant =================
  PERFORM set_config('request.jwt.claim.sub', v_acc_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_acc_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);

  SELECT count(*), max(a.order_value), max(a.party_name) INTO v_int, v_num, v_text
    FROM accountant_orders() a WHERE a.order_id = v_order;
  lines := lines || format('%s T09 accountant_orders() lists the order with the lead''s CURRENT value (%s rows, ₹%s, %s)',
    CASE WHEN v_int = 1 AND v_num = 600000 AND v_text = 'Post-sales verify client' THEN 'PASS' ELSE 'FAIL' END,
    v_int, v_num, v_text);

  SELECT count(*) INTO v_int FROM leads WHERE id = v_lead;
  SELECT count(*) INTO v_num FROM parties WHERE id = v_client;
  lines := lines || format('%s T10 accountant cannot read the lead (%s) or the client (%s)',
    CASE WHEN v_int = 0 AND v_num = 0 THEN 'PASS' ELSE 'FAIL' END, v_int, v_num);

  SELECT count(*) INTO v_int FROM orders WHERE id = v_order;
  lines := lines || format('%s T11 accountant has no direct read of the orders table (%s)',
    CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);

  v_ok := false;
  BEGIN
    PERFORM order_record_booking(v_order, 0, 'upi', NULL);
  EXCEPTION WHEN check_violation THEN v_ok := true;
  END;
  BEGIN
    PERFORM order_record_booking(v_order, 25000, 'crypto', NULL);
    v_ok := false;
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  lines := lines || format('%s T12 a zero amount and an unknown payment mode are refused', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  v_o := order_record_booking(v_order, 25000, 'upi', '  Paid at the showroom  ');
  lines := lines || format('%s T13 accountant records ₹25,000 by UPI (amount %s, mode %s, note "%s", stamped %s, by her %s)',
    CASE WHEN v_o.booking_amount = 25000 AND v_o.booking_mode = 'upi' AND v_o.booking_note = 'Paid at the showroom'
              AND v_o.booking_recorded_at IS NOT NULL AND v_o.booking_recorded_by = v_acc_id
         THEN 'PASS' ELSE 'FAIL' END,
    v_o.booking_amount, v_o.booking_mode, v_o.booking_note, v_o.booking_recorded_at IS NOT NULL, v_o.booking_recorded_by = v_acc_id);

  v_ok := false;
  BEGIN
    PERFORM order_record_booking(v_order, 30000, 'cash', NULL);
  EXCEPTION WHEN check_violation THEN v_ok := true; v_text := SQLERRM;
  END;
  lines := lines || format('%s T14 a second record is refused (%s)', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END, v_text);

  v_ok := false;
  BEGIN
    PERFORM order_correct_booking(v_order, 30000, 'cash', NULL);
  EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
  END;
  lines := lines || format('%s T15 accountant cannot correct it', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);
  PERFORM set_config('role', 'none', true);

  -- ================= T16–T17: estimation after the token =================
  PERFORM set_config('request.jwt.claim.sub', v_ee_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ee_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  SELECT count(*) INTO v_int FROM orders WHERE id = v_order;
  SELECT count(*) INTO v_num FROM leads WHERE id = v_lead;
  lines := lines || format('%s T16 booked: estimation-exec reads the order (%s) and its lead (%s)',
    CASE WHEN v_int = 1 AND v_num = 1 THEN 'PASS' ELSE 'FAIL' END, v_int, v_num);

  SELECT count(*) INTO v_int FROM accountant_orders();
  v_ok := false;
  BEGIN
    PERFORM order_record_booking(v_order, 1, 'cash', NULL);
  EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
  END;
  lines := lines || format('%s T17 estimation-exec gets nothing from accountant_orders() (%s) and cannot record a token',
    CASE WHEN v_int = 0 AND v_ok THEN 'PASS' ELSE 'FAIL' END, v_int);
  PERFORM set_config('role', 'none', true);

  -- ================= T18–T20: the owner =================
  IF v_own_id IS NULL THEN
    lines := lines || 'SKIP T18–T20 no owner login';
  ELSE
    PERFORM set_config('request.jwt.claim.sub', v_own_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_own_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);

    v_o := order_correct_booking(v_order, 30000, 'cash', 'Corrected');
    lines := lines || format('%s T18 owner corrects the token (₹%s %s; original time kept %s; correction stamped %s)',
      CASE WHEN v_o.booking_amount = 30000 AND v_o.booking_mode = 'cash'
                AND v_o.booking_recorded_by = v_acc_id AND v_o.booking_corrected_by = v_own_id
           THEN 'PASS' ELSE 'FAIL' END,
      v_o.booking_amount, v_o.booking_mode, v_o.booking_recorded_by = v_acc_id, v_o.booking_corrected_at IS NOT NULL);

    SELECT count(*) INTO v_int FROM order_events WHERE order_id = v_order;
    lines := lines || format('%s T19 the money trail holds both entries (%s)', CASE WHEN v_int = 2 THEN 'PASS' ELSE 'FAIL' END, v_int);

    SELECT count(*) INTO v_int FROM accountant_orders() WHERE order_id = v_order;
    lines := lines || format('%s T20 owner reads accountant_orders() too (%s)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);
    PERFORM set_config('role', 'none', true);
  END IF;

  -- ================= T21: Seaform opens no order =================
  -- As admin SQL with NO signed-in user: while a JWT is still set,
  -- stamp_business_lead() re-labels a new lead with the tab's business
  -- (Tostem, no header), which made the first version of this test build a
  -- Tostem lead. No owner either — the test exec doesn't work in Seaform.
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type,
                     current_stage, business)
  VALUES (v_site, v_client, NULL, v_exec_id, 'scanning', 'negotiation', 'seaform')
  RETURNING id, business INTO v_lead_sf, v_text;
  UPDATE leads SET current_stage = 'won' WHERE id = v_lead_sf;
  SELECT count(*) INTO v_int FROM orders WHERE lead_id = v_lead_sf;
  lines := lines || format('%s T21 a Seaform deal won opens no order (lead business %s, %s orders)',
    CASE WHEN v_text = 'seaform' AND v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_text, v_int);

  -- ================= report (and roll everything back) =================
  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'POST-SALES VERIFY — % failed. Nothing was saved (this error rolls everything back).\n%',
    n_fail, array_to_string(lines, E'\n');
END
$verify$;
