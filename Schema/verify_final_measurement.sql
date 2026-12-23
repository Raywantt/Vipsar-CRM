-- ============================================================
-- VERIFY: migration_final_measurement.sql, as REAL sessions (post-sales, 2026-12-23)
--
--   * order_record_measurement(): only the order's coordinator or an owner; only
--     once the last visit found the site ready and nothing is still planned;
--     once per order; windows above 0; frost glass and exhaust cut answered;
--     a day that is not in the future
--   * orders_board().measurement: filled for the exec, withheld from the accountant
--
-- Same shape as verify_orders_simplify.sql: real sessions, one DO block that ends
-- by raising an error on purpose, so NOTHING IS SAVED.
--
--   > THE RED ERROR BOX IS THE REPORT. Read the PASS/FAIL lines in it. <
--
-- NEEDS: migration_final_measurement.sql run; active TEST logins with Auth linked
-- for a sales_executive, a sales_coordinator and an accountant; an owner login.
-- ============================================================

DO $verify$
DECLARE
  v_exec integer; v_exec_uid uuid;
  v_sc   integer; v_sc_uid   uuid;
  v_acc  integer; v_acc_uid  uuid;
  v_own  integer; v_own_uid  uuid;

  v_client integer; v_site integer; v_lead integer; o integer;
  v_eng    integer;
  v_tom    date := ((now() AT TIME ZONE 'Asia/Kolkata')::date) + 1;
  v_today  date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_visit  integer;
  v_int    integer;
  v_rec    record;
  v_err    text;

  lines  text[] := ARRAY[]::text[];
  n_fail integer;
BEGIN
  -- Switch to a login: a helper that lives only inside this transaction.
  EXECUTE $f$
    CREATE FUNCTION pg_temp.act_as(u uuid) RETURNS void LANGUAGE plpgsql AS $b$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', u::text, true);
      PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
      PERFORM set_config('role', 'authenticated', true);
    END $b$
  $f$;

  -- ================= setup (as postgres) =================
  SELECT id, auth_user_id INTO v_exec, v_exec_uid FROM employees
   WHERE role = 'sales_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_sc, v_sc_uid FROM employees
   WHERE role = 'sales_coordinator' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_acc, v_acc_uid FROM employees
   WHERE role = 'accountant' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_own, v_own_uid FROM employees
   WHERE role = 'owner' AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  IF v_exec IS NULL OR v_sc IS NULL OR v_acc IS NULL OR v_own IS NULL THEN
    RAISE EXCEPTION 'SETUP: need active TEST logins for an exec, a coordinator and an accountant, and an owner login.';
  END IF;
  SELECT id INTO v_eng FROM site_engineers WHERE is_active ORDER BY sort_order, id LIMIT 1;

  UPDATE employees SET coordinator_id = v_sc WHERE id = v_exec;
  UPDATE post_sales_settings SET live_from = now() - interval '1 minute';
  INSERT INTO employee_preferences (employee_id, show_test_accounts) VALUES (v_own, true)
  ON CONFLICT (employee_id) DO UPDATE SET show_test_accounts = true;

  INSERT INTO parties (party_type, name, mobile, created_by)
  VALUES ('client', 'Final measurement verify client', '9000000003', v_exec) RETURNING id INTO v_client;
  INSERT INTO sites (locality, discovered_by) VALUES ('Final measurement verify site', v_exec) RETURNING id INTO v_site;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type,
                     office_territory, current_stage)
  VALUES (v_site, v_client, v_exec, v_exec, 'scanning', 'ludhiana', 'negotiation') RETURNING id INTO v_lead;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE leads SET current_stage = 'won', order_value = 500000 WHERE id = v_lead;
  SELECT id INTO o FROM orders WHERE lead_id = v_lead;
  lines := lines || format('%s T01 the Won trigger opened an order (%s)', CASE WHEN o IS NOT NULL THEN 'PASS' ELSE 'FAIL' END, o);

  -- ================= get the order to "ready for measurement" =================
  PERFORM pg_temp.act_as(v_acc_uid); PERFORM order_record_booking(o); PERFORM set_config('role', 'none', true);
  PERFORM pg_temp.act_as(v_sc_uid);
  PERFORM order_tick_document(o, 'joinery_details', true);
  PERFORM order_tick_document(o, 'design_sheet', true);
  PERFORM order_set_first_visit(o, v_today, v_eng);
  SELECT id INTO v_visit FROM order_visits WHERE order_id = o AND status = 'planned';
  PERFORM set_config('role', 'none', true);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_record_measurement(o, v_today, v_eng, 6, true, false, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T02 refused while a visit is still planned (%s)',
    CASE WHEN v_err LIKE 'A site visit is still planned%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  PERFORM pg_temp.act_as(v_sc_uid);
  PERFORM order_record_visit(o, v_visit, v_today, v_eng, 'Plaster', 'partial', NULL, false, NULL, NULL, NULL, false);
  PERFORM set_config('role', 'none', true);
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_record_measurement(o, v_today, v_eng, 6, true, false, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T03 refused while the last visit found the site not ready (%s)',
    CASE WHEN v_err LIKE '%once a site visit has found the site ready%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  PERFORM pg_temp.act_as(v_sc_uid);
  PERFORM order_record_visit(o, NULL, v_today, v_eng, 'Flooring', 'yes', NULL, true, NULL, NULL, NULL, false);
  PERFORM set_config('role', 'none', true);

  -- ================= who and what =================
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_exec_uid);
    PERFORM order_record_measurement(o, v_today, v_eng, 6, true, false, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T04 the exec cannot record it (%s)', CASE WHEN v_err LIKE 'Only the order%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_acc_uid);
    PERFORM order_record_measurement(o, v_today, v_eng, 6, true, false, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T05 the accountant cannot record it (%s)', CASE WHEN v_err LIKE 'Only the order%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_record_measurement(o, v_today, v_eng, 0, true, false, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T06 zero windows refused (%s)', CASE WHEN v_err LIKE 'Enter the number of windows%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_record_measurement(o, v_today, v_eng, 6, NULL, false, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T07 frost glass must be answered (%s)', CASE WHEN v_err LIKE 'Say whether the site needs frost%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_record_measurement(o, v_today, v_eng, 6, true, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T08 exhaust cut must be answered (%s)', CASE WHEN v_err LIKE 'Say whether the site needs an exhaust%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_record_measurement(o, v_today + 1, v_eng, 6, true, false, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T09 a future day is refused (%s)', CASE WHEN v_err LIKE 'Pick the day it was measured%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  -- ================= the real one =================
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_record_measurement(o, v_today, v_eng, 6, true, false, 'verify');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  SELECT count(*) INTO v_int FROM order_measurements WHERE order_id = o AND windows = 6 AND frost_glass AND NOT exhaust_cut AND recorded_by = v_sc;
  lines := lines || format('%s T10 the coordinator records it (%s row, %s)', CASE WHEN v_err IS NULL AND v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int, COALESCE(v_err, 'ok'));

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_record_measurement(o, v_today, v_eng, 7, false, false, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T11 a second one is refused (%s)', CASE WHEN v_err LIKE '%already recorded%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  -- ================= the board =================
  PERFORM pg_temp.act_as(v_exec_uid);
  SELECT * INTO v_rec FROM orders_board() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T12 the exec reads it on the board (windows %s, frost %s)',
    CASE WHEN (v_rec.measurement->>'windows')::int = 6 AND (v_rec.measurement->>'frost_glass')::boolean THEN 'PASS' ELSE 'FAIL' END,
    v_rec.measurement->>'windows', v_rec.measurement->>'frost_glass');

  PERFORM pg_temp.act_as(v_acc_uid);
  SELECT * INTO v_rec FROM orders_board() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T13 the accountant gets none of it', CASE WHEN v_rec.measurement IS NULL THEN 'PASS' ELSE 'FAIL' END);

  -- ================= report =================
  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'FINAL MEASUREMENT VERIFY — % failed\n%\n(rolled back on purpose — nothing was saved)', n_fail, array_to_string(lines, E'\n');
END
$verify$;
