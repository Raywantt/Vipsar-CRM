-- ============================================================
-- VERIFY: migration_orders_board.sql, as REAL sessions (POST-SALES.md section 7)
--
-- orders_board() is the one read behind the Orders screen for every role. This
-- checks, for each role, WHICH orders it returns, WHAT is inside a row, and -
-- the strongest check - that the orders it returns are exactly the ones the
-- orders TABLE's own RLS shows that person (so the board can never show more,
-- or less, than the rules the lead page already follows).
--
-- Same shape as verify_post_sales_step2.sql: switch to the `authenticated` role
-- and set the JWT's `sub` to a test login's Auth user id. NOTHING IS SAVED: one
-- DO block that ends by raising an error on purpose, which rolls back every row
-- it created and everything it borrowed (the exec's coordinator and manager,
-- the BDM coordinator, the switch).
--
--   > THE RED ERROR BOX IS THE REPORT. Read the PASS/FAIL lines in it. <
--
-- NEEDS: both post-sales migrations + migration_orders_board.sql run; active
-- TEST logins with Auth linked for a sales_executive and a sales_coordinator
-- (required) and, each optional (its checks are SKIPped without one), a
-- sales_manager, a business_development_manager, an accountant, an
-- estimation_executive and a production_executive. An owner login is used.
--
-- RUN: paste into the Supabase SQL Editor, press Run, copy the whole error
-- message back.
-- ============================================================

DO $verify$
DECLARE
  v_exec  integer; v_exec_uid uuid;
  v_sc    integer; v_sc_uid   uuid;
  v_sm    integer; v_sm_uid   uuid;
  v_bdm   integer; v_bdm_uid  uuid;
  v_acc   integer; v_acc_uid  uuid;
  v_est   integer; v_est_uid  uuid;
  v_prod  integer; v_prod_uid uuid;
  v_own   integer; v_own_uid  uuid;

  v_client integer;
  v_site   integer;
  v_a integer; v_b integer; v_c integer;     -- leads: exec's, BDM's, owner's
  o_a integer; o_b integer; o_c integer;     -- their orders
  v_eng    integer;
  v_pick   integer;

  v_int  integer;
  v_int2 integer;
  v_int3 integer; v_int4 integer;
  v_rec  record;
  v_ok   boolean;
  v_text text;

  lines  text[] := ARRAY[]::text[];
  n_fail integer;
BEGIN
  -- ================= setup (as postgres) =================
  SELECT id, auth_user_id INTO v_exec, v_exec_uid FROM employees
   WHERE role = 'sales_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_sc, v_sc_uid FROM employees
   WHERE role = 'sales_coordinator' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  IF v_exec IS NULL OR v_sc IS NULL THEN
    RAISE EXCEPTION 'SETUP: need active TEST logins for a sales_executive and a sales_coordinator.';
  END IF;
  SELECT id, auth_user_id INTO v_sm, v_sm_uid FROM employees
   WHERE role = 'sales_manager' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_bdm, v_bdm_uid FROM employees
   WHERE role = 'business_development_manager' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_acc, v_acc_uid FROM employees
   WHERE role = 'accountant' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_est, v_est_uid FROM employees
   WHERE role = 'estimation_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_prod, v_prod_uid FROM employees
   WHERE role = 'production_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_own, v_own_uid FROM employees
   WHERE role = 'owner' AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  IF v_own IS NULL THEN RAISE EXCEPTION 'SETUP: need an active owner login.'; END IF;
  SELECT id INTO v_eng FROM site_engineers WHERE is_active ORDER BY sort_order, id LIMIT 1;

  -- Borrowed, rolled back.
  UPDATE employees SET coordinator_id = v_sc WHERE id = v_exec;
  IF v_sm IS NOT NULL THEN UPDATE employees SET manager_id = v_sm WHERE id = v_exec; END IF;
  UPDATE post_sales_settings SET bdm_orders_coordinator_id = v_sc, live_from = now() - interval '1 minute';
  INSERT INTO employee_preferences (employee_id, show_test_accounts) VALUES (v_own, true)
  ON CONFLICT (employee_id) DO UPDATE SET show_test_accounts = true;

  INSERT INTO parties (party_type, name, mobile, created_by)
  VALUES ('client', 'Orders board verify client', '9000000002', v_exec) RETURNING id INTO v_client;
  INSERT INTO sites (locality, discovered_by) VALUES ('Orders board verify site', v_exec) RETURNING id INTO v_site;

  -- A: the exec's deal, tagged to the BDM (if there is one). B: the BDM's own
  -- deal. C: the owner's own deal. Created as admin, then Won.
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type,
                     office_territory, current_stage, bdm_employee_id)
  VALUES (v_site, v_client, v_exec, v_exec, 'scanning', 'ludhiana', 'negotiation', v_bdm) RETURNING id INTO v_a;
  IF v_bdm IS NOT NULL THEN
    INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type,
                       office_territory, current_stage, bdm_employee_id)
    VALUES (v_site, v_client, v_bdm, v_bdm, 'scanning', 'ludhiana', 'negotiation', v_bdm) RETURNING id INTO v_b;
  END IF;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type,
                     office_territory, current_stage)
  VALUES (v_site, v_client, v_own, v_own, 'scanning', 'ludhiana', 'negotiation') RETURNING id INTO v_c;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE leads SET current_stage = 'won', order_value = 500000 WHERE id = v_a;
  IF v_b IS NOT NULL THEN UPDATE leads SET current_stage = 'won', order_value = 100000 WHERE id = v_b; END IF;
  UPDATE leads SET current_stage = 'won', order_value = 300000 WHERE id = v_c;
  SELECT id INTO o_a FROM orders WHERE lead_id = v_a;
  SELECT id INTO o_b FROM orders WHERE lead_id = v_b;
  SELECT id INTO o_c FROM orders WHERE lead_id = v_c;
  lines := lines || format('%s T01 three orders opened by the Won trigger (%s, %s, %s)',
    CASE WHEN o_a IS NOT NULL AND (v_b IS NULL OR o_b IS NOT NULL) AND o_c IS NOT NULL THEN 'PASS' ELSE 'FAIL' END, o_a, o_b, o_c);

  -- ================= the exec =================
  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  SELECT count(*) INTO v_int  FROM orders_board() WHERE lead_id = v_a;
  SELECT count(*) INTO v_int2 FROM orders_board() WHERE lead_id IN (COALESCE(v_b, -1), v_c);
  SELECT * INTO v_rec FROM orders_board() WHERE lead_id = v_a;
  SELECT count(*) INTO v_int3 FROM (
    (SELECT order_id FROM orders_board() EXCEPT SELECT id FROM orders)
    UNION ALL
    (SELECT id FROM orders EXCEPT SELECT order_id FROM orders_board())) x;
  lines := lines || format('%s T02 exec: sees their own deal (%s), not the others (%s); mobile %s, no amount %s, can open %s, cannot handle %s',
    CASE WHEN v_int = 1 AND v_int2 = 0 AND v_rec.party_mobile = '9000000002' AND v_rec.booking_amount IS NULL
              AND v_rec.can_open_lead AND NOT v_rec.can_handle THEN 'PASS' ELSE 'FAIL' END,
    v_int, v_int2, v_rec.party_mobile IS NOT NULL, v_rec.booking_amount IS NULL, v_rec.can_open_lead, NOT v_rec.can_handle);
  lines := lines || format('%s T03 exec: the board is exactly what the orders table shows them (%s differ)',
    CASE WHEN v_int3 = 0 THEN 'PASS' ELSE 'FAIL' END, v_int3);
  PERFORM set_config('role', 'none', true);

  -- ================= the token on A (the test accountant, else the owner) =================
  PERFORM set_config('request.jwt.claim.sub', COALESCE(v_acc_uid, v_own_uid)::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', COALESCE(v_acc_uid, v_own_uid), 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM order_record_booking(o_a, 25000, 'upi', 'orders board verify');
  PERFORM set_config('role', 'none', true);

  -- ================= the accountant =================
  IF v_acc IS NULL THEN
    lines := lines || 'SKIP T04 no test accountant login';
  ELSE
    PERFORM set_config('request.jwt.claim.sub', v_acc_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_acc_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    -- Her scope is "test sees test, real sees real" (order_test_scope_ok): the
    -- test accountant sees the two test deals (A, B) and not the real owner's C.
    SELECT count(*) INTO v_int FROM orders_board() WHERE lead_id IN (v_a, COALESCE(v_b, -1));
    SELECT count(*) INTO v_int4 FROM orders_board() WHERE lead_id = v_c;
    SELECT * INTO v_rec FROM orders_board() WHERE lead_id = v_a;
    SELECT count(*) INTO v_int2 FROM orders WHERE lead_id = v_a;   -- no direct table read
    lines := lines || format('%s T04 accountant: sees the test deals (%s) and not the real owner''s (%s); amount %s; no mobile %s, no documents %s, no visits %s, cannot open the lead %s; no direct table read (%s rows)',
      CASE WHEN v_int = (CASE WHEN v_b IS NULL THEN 1 ELSE 2 END) AND v_int4 = 0 AND v_rec.booking_amount = 25000
                AND v_rec.party_mobile IS NULL AND v_rec.joinery_details_received_at IS NULL AND v_rec.visits IS NULL
                AND NOT v_rec.can_open_lead AND v_int2 = 0 THEN 'PASS' ELSE 'FAIL' END,
      v_int, v_int4, v_rec.booking_amount, v_rec.party_mobile IS NULL, v_rec.joinery_details_received_at IS NULL,
      v_rec.visits IS NULL, NOT v_rec.can_open_lead, v_int2);
    PERFORM set_config('role', 'none', true);
  END IF;

  -- ================= the owner =================
  PERFORM set_config('request.jwt.claim.sub', v_own_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_own_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  SELECT count(*) INTO v_int FROM orders_board() WHERE lead_id IN (v_a, COALESCE(v_b, -1), v_c);
  SELECT * INTO v_rec FROM orders_board() WHERE lead_id = v_a;
  SELECT count(*) INTO v_int3 FROM (
    (SELECT order_id FROM orders_board() EXCEPT SELECT id FROM orders)
    UNION ALL
    (SELECT id FROM orders EXCEPT SELECT order_id FROM orders_board())) x;
  lines := lines || format('%s T05 owner: sees every order (%s); the amount (%s) and the mobile; can open it %s; the board matches the orders table (%s differ)',
    CASE WHEN v_int = (CASE WHEN v_b IS NULL THEN 2 ELSE 3 END) AND v_rec.booking_amount = 25000
              AND v_rec.party_mobile IS NOT NULL AND v_rec.can_open_lead AND v_int3 = 0 THEN 'PASS' ELSE 'FAIL' END,
    v_int, v_rec.booking_amount, v_rec.can_open_lead, v_int3);
  PERFORM set_config('role', 'none', true);

  -- ================= the coordinator: ticks both documents, sets the first visit =================
  PERFORM set_config('request.jwt.claim.sub', v_sc_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sc_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM order_tick_document(o_a, 'joinery_details', true);
  PERFORM order_tick_document(o_a, 'design_sheet', true);
  PERFORM order_set_first_visit(o_a, (now() AT TIME ZONE 'Asia/Kolkata')::date + 3, v_eng);
  SELECT count(*) INTO v_int  FROM orders_board() WHERE lead_id IN (v_a, COALESCE(v_b, -1));
  SELECT count(*) INTO v_int2 FROM orders_board() WHERE lead_id = v_c;
  SELECT * INTO v_rec FROM orders_board() WHERE lead_id = v_a;
  SELECT count(*) INTO v_int3 FROM (
    (SELECT order_id FROM orders_board() EXCEPT SELECT id FROM orders)
    UNION ALL
    (SELECT id FROM orders EXCEPT SELECT order_id FROM orders_board())) x;
  lines := lines || format('%s T06 coordinator: sees their team''s deal and the BDM deal (%s), not the owner''s (%s); no amount %s; can handle %s; the board matches the orders table (%s differ)',
    CASE WHEN v_int = (CASE WHEN v_b IS NULL THEN 1 ELSE 2 END) AND v_int2 = 0 AND v_rec.booking_amount IS NULL
              AND v_rec.can_handle AND v_int3 = 0 THEN 'PASS' ELSE 'FAIL' END,
    v_int, v_int2, v_rec.booking_amount IS NULL, v_rec.can_handle, v_int3);
  PERFORM set_config('role', 'none', true);

  -- ================= the shape the lead page's section draws from =================
  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  SELECT * INTO v_rec FROM orders_board() WHERE lead_id = v_a;
  v_ok := jsonb_array_length(v_rec.visits) = 1
          AND v_rec.visits -> 0 ->> 'visit_no' = '1'
          AND v_rec.visits -> 0 ->> 'status' = 'planned'
          AND v_rec.visits -> 0 -> 'site_engineers' ->> 'name' IS NOT NULL
          AND v_rec.visits -> 0 -> 'exec' ->> 'name' IS NOT NULL
          AND v_rec.joinery_details_received_at IS NOT NULL AND v_rec.design_sheet_received_at IS NOT NULL
          AND v_rec.joinery_by_name IS NOT NULL;
  lines := lines || format('%s T07 exec: the row carries the documents and the visit in the lead page''s own shape (%s)',
    CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END, left(v_rec.visits::text, 160));
  PERFORM set_config('role', 'none', true);

  -- ================= the manager =================
  IF v_sm IS NULL THEN
    lines := lines || 'SKIP T08 no test manager login';
  ELSE
    PERFORM set_config('request.jwt.claim.sub', v_sm_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sm_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    SELECT count(*) INTO v_int  FROM orders_board() WHERE lead_id = v_a;
    SELECT count(*) INTO v_int2 FROM orders_board() WHERE lead_id IN (COALESCE(v_b, -1), v_c);
    SELECT * INTO v_rec FROM orders_board() WHERE lead_id = v_a;
    SELECT count(*) INTO v_int3 FROM (
      (SELECT order_id FROM orders_board() EXCEPT SELECT id FROM orders)
      UNION ALL
      (SELECT id FROM orders EXCEPT SELECT order_id FROM orders_board())) x;
    lines := lines || format('%s T08 manager: sees their exec''s deal (%s), not the others (%s); no amount %s; cannot handle %s; the board matches the orders table (%s differ)',
      CASE WHEN v_int = 1 AND v_int2 = 0 AND v_rec.booking_amount IS NULL AND NOT v_rec.can_handle AND v_int3 = 0
           THEN 'PASS' ELSE 'FAIL' END,
      v_int, v_int2, v_rec.booking_amount IS NULL, NOT v_rec.can_handle, v_int3);
    PERFORM set_config('role', 'none', true);
  END IF;

  -- ================= the BDM =================
  IF v_bdm IS NULL THEN
    lines := lines || 'SKIP T09 no test BDM login';
  ELSE
    PERFORM set_config('request.jwt.claim.sub', v_bdm_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_bdm_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    SELECT count(*) INTO v_int  FROM orders_board() WHERE lead_id IN (v_a, v_b);
    SELECT count(*) INTO v_int2 FROM orders_board() WHERE lead_id = v_c;
    SELECT count(*) INTO v_int3 FROM (
      (SELECT order_id FROM orders_board() EXCEPT SELECT id FROM orders)
      UNION ALL
      (SELECT id FROM orders EXCEPT SELECT order_id FROM orders_board())) x;
    lines := lines || format('%s T09 BDM: sees the deal they brought in and their own (%s), not the owner''s (%s); the board matches the orders table (%s differ)',
      CASE WHEN v_int = 2 AND v_int2 = 0 AND v_int3 = 0 THEN 'PASS' ELSE 'FAIL' END, v_int, v_int2, v_int3);
    PERFORM set_config('role', 'none', true);
  END IF;

  -- ================= the Estimation Executive: booked orders only =================
  IF v_est IS NULL THEN
    lines := lines || 'SKIP T10 no test estimation executive login';
  ELSE
    PERFORM set_config('request.jwt.claim.sub', v_est_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_est_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    SELECT count(*) INTO v_int  FROM orders_board() WHERE lead_id = v_a;
    SELECT count(*) INTO v_int2 FROM orders_board() WHERE lead_id IN (COALESCE(v_b, -1), v_c);
    SELECT * INTO v_rec FROM orders_board() WHERE lead_id = v_a;
    SELECT count(*) INTO v_int3 FROM (
      (SELECT order_id FROM orders_board() EXCEPT SELECT id FROM orders)
      UNION ALL
      (SELECT id FROM orders EXCEPT SELECT order_id FROM orders_board())) x;
    lines := lines || format('%s T10 estimation: sees the booked deal (%s), not the unbooked (%s); no amount %s; the board matches the orders table (%s differ)',
      CASE WHEN v_int = 1 AND v_int2 = 0 AND v_rec.booking_amount IS NULL AND v_int3 = 0 THEN 'PASS' ELSE 'FAIL' END,
      v_int, v_int2, v_rec.booking_amount IS NULL, v_int3);
    PERFORM set_config('role', 'none', true);
  END IF;

  -- ================= the Production Executive: nothing =================
  IF v_prod IS NULL THEN
    lines := lines || 'SKIP T11 no test production executive login';
  ELSE
    PERFORM set_config('request.jwt.claim.sub', v_prod_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_prod_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    SELECT count(*) INTO v_int FROM orders_board();
    lines := lines || format('%s T11 production executive: nothing (%s rows)', CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);
    PERFORM set_config('role', 'none', true);
  END IF;

  -- ================= signed out: nothing =================
  v_ok := false;
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claims', '', true);
    PERFORM set_config('role', 'anon', true);
    PERFORM * FROM orders_board();
  EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
  END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T12 not signed in: the function is refused', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  -- ================= report (and roll everything back) =================
  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'ORDERS BOARD VERIFY — % failed. Nothing was saved (this error rolls everything back).\n%',
    n_fail, array_to_string(lines, E'\n');
END
$verify$;
