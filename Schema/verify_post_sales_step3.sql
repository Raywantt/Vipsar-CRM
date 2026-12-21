-- ============================================================
-- VERIFY: migration_post_sales_step3.sql, as REAL sessions (POST-SALES.md §6,
-- Step 3 - the site visit log and the BDM-deals coordinator's lead page)
--
-- Same shape as verify_post_sales_step2.sql: switch to the `authenticated` role
-- and set the JWT's `sub` to a test login's Auth user id, so auth.uid(),
-- current_employee_id() and every policy evaluate exactly as in the app.
--
-- NOTHING IS SAVED. One DO block that ends by raising an error on purpose,
-- which rolls back every row it created, the switch it turned on, and the
-- settings it borrowed.
--
--   ► THE RED ERROR BOX IS THE REPORT. Read the PASS/FAIL lines in it. ◄
--
-- NEEDS: all three post-sales migrations run; active TEST logins with Auth
-- linked for a sales_executive ('exec') and a sales_coordinator ('sc'). A test
-- BDM is used for T13-T17 if there is one.
--
-- RUN: paste into the Supabase SQL Editor, press Run, copy the whole error
-- message back.
-- ============================================================

DO $verify$
DECLARE
  v_exec_id integer;  v_exec_uid uuid;
  v_sc_id   integer;  v_sc_uid   uuid;
  v_bdm_id  integer;  v_bdm_uid  uuid;
  v_other_sc integer; v_other_uid uuid;

  v_client  integer;
  v_site    integer;
  v_lead    integer;
  v_lead_2  integer;
  v_lead_b  integer;
  v_order   integer;
  v_order_2 integer;
  v_order_b integer;
  v_eng     integer;
  v_eng2    integer;
  v_today   date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_v       order_visits;
  v_p       order_visits;
  v_int     integer;
  v_int2    integer;
  v_text    text;
  v_ok      boolean;
  v_json    jsonb;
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
    RAISE EXCEPTION 'SETUP: need active TEST logins for a sales_executive and a sales_coordinator.';
  END IF;
  SELECT id, auth_user_id INTO v_bdm_id, v_bdm_uid FROM employees
   WHERE role = 'business_development_manager' AND is_test_account AND is_active AND auth_user_id IS NOT NULL
   ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_other_sc, v_other_uid FROM employees
   WHERE role = 'sales_coordinator' AND is_active AND auth_user_id IS NOT NULL AND id <> v_sc_id
   ORDER BY id LIMIT 1;
  SELECT id INTO v_eng FROM site_engineers WHERE is_active ORDER BY sort_order, id LIMIT 1;
  SELECT id INTO v_eng2 FROM site_engineers WHERE is_active AND id <> v_eng ORDER BY sort_order, id LIMIT 1;

  UPDATE employees SET coordinator_id = v_sc_id WHERE id = v_exec_id;
  UPDATE post_sales_settings SET bdm_orders_coordinator_id = v_sc_id, live_from = now() - interval '1 minute';

  INSERT INTO parties (party_type, name, mobile, created_by)
  VALUES ('client', 'Post-sales step 3 verify client', '9000000001', v_exec_id) RETURNING id INTO v_client;
  INSERT INTO sites (locality, site_stage, discovered_by) VALUES ('Step 3 verify site', 'DPC', v_exec_id) RETURNING id INTO v_site;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type, office_territory, current_stage)
  VALUES (v_site, v_client, v_exec_id, v_exec_id, 'scanning', 'ludhiana', 'negotiation') RETURNING id INTO v_lead;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type, office_territory, current_stage)
  VALUES (v_site, v_client, v_exec_id, v_exec_id, 'scanning', 'ludhiana', 'negotiation') RETURNING id INTO v_lead_2;

  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  UPDATE leads SET current_stage = 'won', order_value = 500000 WHERE id IN (v_lead, v_lead_2);
  PERFORM set_config('role', 'none', true);
  SELECT id INTO v_order FROM orders WHERE lead_id = v_lead;
  SELECT id INTO v_order_2 FROM orders WHERE lead_id = v_lead_2;

  UPDATE orders SET booking_amount = 25000, booking_mode = 'upi', booking_recorded_at = now(), booking_recorded_by = v_sc_id,
         joinery_details_received_at = now(), design_sheet_received_at = now()
   WHERE id IN (v_order, v_order_2);

  -- ================= the coordinator: the first visit =================
  PERFORM set_config('request.jwt.claim.sub', v_sc_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sc_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  v_p := order_set_first_visit(v_order, v_today, v_eng);

  -- T01: a visit dated in the future is refused
  v_ok := false;
  BEGIN
    PERFORM order_record_visit(v_order, v_p.id, v_today + 1, v_eng, 'Plaster', 'yes', NULL, true, NULL, NULL, NULL, false);
  EXCEPTION WHEN check_violation THEN v_ok := true;
  END;
  lines := lines || format('%s T01 a visit dated in the future is refused', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  -- T02: not ready, no next visit, not "unknown"
  v_ok := false;
  BEGIN
    PERFORM order_record_visit(v_order, v_p.id, v_today, v_eng, 'Plaster', 'no', NULL, false, NULL, NULL, NULL, false);
  EXCEPTION WHEN check_violation THEN v_ok := true;
  END;
  lines := lines || format('%s T02 not ready needs a next visit or "not known yet"', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  -- T03: a new visit while one is planned
  v_ok := false;
  BEGIN
    PERFORM order_record_visit(v_order, NULL, v_today, v_eng, 'Plaster', 'yes', NULL, true, NULL, NULL, NULL, false);
  EXCEPTION WHEN check_violation THEN v_ok := true;
  END;
  lines := lines || format('%s T03 no extra visit while one is planned', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  -- T04: record the planned first visit, not ready, next visit in a week
  v_v := order_record_visit(v_order, v_p.id, v_today, v_eng, 'Plaster', 'partial', 'Fix the sill', false, 'Come back', v_today + 7, v_eng2, false);
  PERFORM set_config('role', 'none', true);
  SELECT count(*) INTO v_int FROM order_visits WHERE order_id = v_order;
  SELECT site_stage INTO v_text FROM sites WHERE id = v_site;
  lines := lines || format('%s T04 first visit recorded (done, no. %s, initial) and visit 2 planned (%s rows)',
    CASE WHEN v_v.status = 'done' AND v_v.visit_no = 1 AND v_v.kind = 'initial' AND v_v.recorded_by = v_sc_id AND v_int = 2 THEN 'PASS' ELSE 'FAIL' END,
    v_v.visit_no, v_int);
  lines := lines || format('%s T05 the stage found updated the site (%s)', CASE WHEN v_text = 'Plaster' THEN 'PASS' ELSE 'FAIL' END, v_text);

  -- ================= the exec cannot record =================
  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  v_ok := false;
  BEGIN
    PERFORM order_set_next_visit(v_order, v_today + 3, v_eng);
  EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
  END;
  lines := lines || format('%s T06 the exec cannot plan or record visits', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  -- ================= the coordinator again =================
  PERFORM set_config('request.jwt.claim.sub', v_sc_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sc_uid, 'role', 'authenticated')::text, true);

  v_v := order_set_next_visit(v_order, v_today + 9, v_eng);
  lines := lines || format('%s T07 moving the next visit works (%s)', CASE WHEN v_v.visit_no = 2 AND v_v.changed_by = v_sc_id AND v_v.planned_for = v_today + 9 THEN 'PASS' ELSE 'FAIL' END, v_v.planned_for);

  v_v := order_record_visit(v_order, v_v.id, v_today, v_eng, 'Flooring', 'yes', NULL, true, NULL, NULL, NULL, false);
  SELECT * INTO v_rec FROM coordinator_orders() WHERE order_id = v_order;
  lines := lines || format('%s T08 visit 2 ready: %s done, last ready %s, nothing planned (%s)',
    CASE WHEN v_rec.visits_done = 2 AND v_rec.last_ready AND v_rec.planned_visit_id IS NULL THEN 'PASS' ELSE 'FAIL' END,
    v_rec.visits_done, v_rec.last_ready, v_rec.planned_visit_id);

  -- T09: another visit after "ready", recorded as not ready, next not known
  v_v := order_set_next_visit(v_order, v_today + 2, v_eng);
  v_v := order_record_visit(v_order, v_v.id, v_today, v_eng, 'Flooring', 'no', NULL, false, NULL, NULL, NULL, true);
  SELECT * INTO v_rec FROM coordinator_orders() WHERE order_id = v_order;
  lines := lines || format('%s T09 "client will call" is kept (unknown %s, ready %s)',
    CASE WHEN v_rec.next_visit_unknown AND NOT v_rec.last_ready AND v_rec.planned_visit_id IS NULL THEN 'PASS' ELSE 'FAIL' END,
    v_rec.next_visit_unknown, v_rec.last_ready);

  -- T10: an unplanned visit can be recorded (visit set not needed)
  v_v := order_record_visit(v_order, NULL, v_today, v_eng, 'Flooring', 'yes', NULL, true, NULL, NULL, NULL, false);
  lines := lines || format('%s T10 an unplanned visit is recorded (no. %s, revisit)',
    CASE WHEN v_v.visit_no = 4 AND v_v.kind = 'revisit' AND v_v.status = 'done' THEN 'PASS' ELSE 'FAIL' END, v_v.visit_no);

  -- T11: planning a next visit needs a recorded one first
  v_ok := false;
  BEGIN
    PERFORM order_set_next_visit(v_order_2, v_today + 3, v_eng);
  EXCEPTION WHEN check_violation THEN v_ok := true;
  END;
  lines := lines || format('%s T11 the next visit needs a recorded first one', CASE WHEN v_ok THEN 'PASS' ELSE 'FAIL' END);

  -- ================= the exec reads the visits =================
  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_int FROM order_visits WHERE order_id = v_order;
  v_ok := false;
  BEGIN
    SELECT booking_amount INTO v_int2 FROM orders WHERE id = v_order;
  EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
  END;
  lines := lines || format('%s T12 the exec reads every visit (%s) and still not the amount (%s)',
    CASE WHEN v_int = 4 AND v_ok THEN 'PASS' ELSE 'FAIL' END, v_int, v_ok);
  PERFORM set_config('role', 'none', true);

  -- ================= a BDM's own deal =================
  IF v_bdm_id IS NULL THEN
    lines := lines || 'SKIP T13-T17 no test BDM login'::text;
  ELSE
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claims', '', true);
    INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type, office_territory, current_stage)
    VALUES (v_site, v_client, v_bdm_id, v_bdm_id, 'scanning', 'ludhiana', 'negotiation') RETURNING id INTO v_lead_b;
    UPDATE leads SET current_stage = 'won', order_value = 100000 WHERE id = v_lead_b;
    SELECT id INTO v_order_b FROM orders WHERE lead_id = v_lead_b;

    PERFORM set_config('request.jwt.claim.sub', v_sc_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sc_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    SELECT count(*) INTO v_int FROM leads WHERE id = v_lead_b;
    SELECT count(*) INTO v_int2 FROM leads WHERE id = v_lead_b OR current_stage = 'won' AND owner_employee_id = v_bdm_id;
    lines := lines || format('%s T13 the deal is NOT in the coordinator''s lists (%s rows of leads)',
      CASE WHEN v_int = 0 AND v_int2 = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);

    v_json := bdm_order_lead(v_lead_b);
    lines := lines || format('%s T14 ...but opens its lead page: client %s, site %s',
      CASE WHEN v_json -> 'lead' ->> 'id' = v_lead_b::text AND v_json -> 'party' ->> 'name' = 'Post-sales step 3 verify client'
                AND v_json -> 'site' ->> 'locality' = 'Step 3 verify site' AND jsonb_typeof(v_json -> 'stageHistory') = 'array'
           THEN 'PASS' ELSE 'FAIL' END,
      v_json -> 'party' ->> 'name', v_json -> 'site' ->> 'locality');

    SELECT count(*) INTO v_int FROM orders WHERE lead_id = v_lead_b;
    lines := lines || format('%s T15 ...and reads its order for After the win (%s)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);
    PERFORM set_config('role', 'none', true);

    PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
    PERFORM set_config('role', 'authenticated', true);
    v_json := bdm_order_lead(v_lead_b);
    lines := lines || format('%s T16 the exec gets nothing from it', CASE WHEN v_json IS NULL THEN 'PASS' ELSE 'FAIL' END);
    PERFORM set_config('role', 'none', true);

    IF v_other_sc IS NULL THEN
      lines := lines || 'SKIP T17 no second coordinator login'::text;
    ELSE
      PERFORM set_config('request.jwt.claim.sub', v_other_uid::text, true);
      PERFORM set_config('request.jwt.claims', json_build_object('sub', v_other_uid, 'role', 'authenticated')::text, true);
      PERFORM set_config('role', 'authenticated', true);
      v_json := bdm_order_lead(v_lead_b);
      lines := lines || format('%s T17 another coordinator gets nothing', CASE WHEN v_json IS NULL THEN 'PASS' ELSE 'FAIL' END);
      PERFORM set_config('role', 'none', true);
    END IF;
  END IF;

  -- ================= report (and roll everything back) =================
  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'POST-SALES STEP 3 VERIFY — % failed. Nothing was saved (this error rolls everything back).\n%',
    n_fail, array_to_string(lines, E'\n');
END
$verify$;
