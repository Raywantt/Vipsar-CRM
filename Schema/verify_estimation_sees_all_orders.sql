-- ============================================================
-- VERIFY: migration_estimation_sees_all_orders.sql, as REAL sessions (2026-12-24)
--
--   * a freshly won order (booking NOT yet recorded) is on the Estimation
--     Executive's Orders board, with no booking amount
--   * she can open that lead (read-only) and read the order itself
--   * she still cannot change anything (no write function lets her in)
--   * the accountant and the exec see the same order as before
--
-- Real sessions in one DO block that ends by raising an error on purpose, so
-- NOTHING IS SAVED.   > THE RED ERROR BOX IS THE REPORT. <
--
-- NEEDS: the migration run; active TEST logins (Auth linked) for an exec, an
-- accountant and an Estimation Executive, and an owner login.
-- ============================================================

DO $verify$
DECLARE
  v_exec integer; v_exec_uid uuid;
  v_acc  integer; v_acc_uid  uuid;
  v_est  integer; v_est_uid  uuid;
  v_own  integer; v_own_uid  uuid;
  v_client integer; v_site integer; v_lead integer; o integer;
  v_int integer; v_rec record; v_err text;
  lines  text[] := ARRAY[]::text[];
  n_fail integer;
BEGIN
  EXECUTE $f$
    CREATE FUNCTION pg_temp.act_as(u uuid) RETURNS void LANGUAGE plpgsql AS $b$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', u::text, true);
      PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
      PERFORM set_config('role', 'authenticated', true);
    END $b$
  $f$;

  SELECT id, auth_user_id INTO v_exec, v_exec_uid FROM employees
   WHERE role = 'sales_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_acc, v_acc_uid FROM employees
   WHERE role = 'accountant' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_est, v_est_uid FROM employees
   WHERE role = 'estimation_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_own, v_own_uid FROM employees
   WHERE role = 'owner' AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  IF v_exec IS NULL OR v_acc IS NULL OR v_est IS NULL OR v_own IS NULL THEN
    RAISE EXCEPTION 'SETUP: need active TEST logins for an exec, an accountant and an Estimation Executive, and an owner login.';
  END IF;

  UPDATE post_sales_settings SET live_from = now() - interval '1 minute';
  INSERT INTO employee_preferences (employee_id, show_test_accounts) VALUES (v_own, true)
  ON CONFLICT (employee_id) DO UPDATE SET show_test_accounts = true;

  INSERT INTO parties (party_type, name, mobile, created_by)
  VALUES ('client', 'Estimation sees all verify client', '9000000004', v_exec) RETURNING id INTO v_client;
  INSERT INTO sites (locality, discovered_by) VALUES ('Estimation sees all verify site', v_exec) RETURNING id INTO v_site;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type, office_territory, current_stage)
  VALUES (v_site, v_client, v_exec, v_exec, 'scanning', 'ludhiana', 'negotiation') RETURNING id INTO v_lead;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE leads SET current_stage = 'won', order_value = 500000 WHERE id = v_lead;
  SELECT id INTO o FROM orders WHERE lead_id = v_lead;
  lines := lines || format('%s T01 the Won trigger opened an order (%s), booking not recorded',
    CASE WHEN o IS NOT NULL AND (SELECT booking_recorded_at IS NULL FROM orders WHERE id = o) THEN 'PASS' ELSE 'FAIL' END, o);

  -- ---- the Estimation Executive, before any booking ----
  PERFORM pg_temp.act_as(v_est_uid);
  SELECT * INTO v_rec FROM orders_board() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T02 the un-booked order is on her board', CASE WHEN v_rec.order_id = o THEN 'PASS' ELSE 'FAIL' END);

  PERFORM pg_temp.act_as(v_est_uid);
  SELECT count(*) INTO v_int FROM orders WHERE id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T03 she can read the order itself (%s row)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  PERFORM pg_temp.act_as(v_est_uid);
  SELECT count(*) INTO v_int FROM leads WHERE id = v_lead;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T04 she can open the lead (read-only) (%s row)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  -- the booking amount stays out of her reach
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_est_uid);
    PERFORM booking_amount FROM orders WHERE id = o;
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T05 she still cannot read the booking amount column (%s)', CASE WHEN v_err IS NOT NULL THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_err, 'it let her'));

  -- ---- she cannot change anything ----
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_est_uid);
    PERFORM order_record_booking(o);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T06 she cannot record the booking (%s)', CASE WHEN v_err IS NOT NULL THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_err, 'it let her'));

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_est_uid);
    PERFORM order_tick_document(o, 'joinery_details', true);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T07 she cannot tick a document (%s)', CASE WHEN v_err IS NOT NULL THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_err, 'it let her'));

  -- ---- the others are unchanged ----
  PERFORM pg_temp.act_as(v_acc_uid);
  SELECT count(*) INTO v_int FROM orders_board() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T08 the accountant still sees it (%s)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  PERFORM pg_temp.act_as(v_exec_uid);
  SELECT count(*) INTO v_int FROM orders_board() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T09 the exec still sees their own (%s)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  -- ---- after the booking she still sees it, once ----
  PERFORM pg_temp.act_as(v_acc_uid); PERFORM order_record_booking(o); PERFORM set_config('role', 'none', true);
  PERFORM pg_temp.act_as(v_est_uid);
  SELECT count(*) INTO v_int FROM orders_board() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T10 after the booking it is on her board exactly once (%s)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'ESTIMATION SEES ALL ORDERS VERIFY — % failed\n%\n(rolled back on purpose — nothing was saved)', n_fail, array_to_string(lines, E'\n');
END
$verify$;
