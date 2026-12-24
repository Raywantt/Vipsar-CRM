-- ============================================================
-- VERIFY: migration_production_docket.sql, as REAL sessions (post-sales, 2026-12-24)
--
--   * the Production Executive is told when the final measurement is saved, sees
--     the deal in docket_queue() (and an exec does not), and can make the docket;
--     nobody else can
--   * every input rule (shipping, colour list, windows, MS, submerge)
--   * once per order, and only after the final measurement
--   * the Estimation Executive is told; the Production Executive's own alert is
--     marked seen
--   * the board carries the docket (not to the accountant); a correction keeps
--     who and whencommit comm
--
-- Same shape as verify_final_measurement.sql: real sessions, one DO block that
-- ends by raising an error on purpose, so NOTHING IS SAVED. It adds its own
-- test colour inside the transaction, so it works before the real list exists.
--
--   > THE RED ERROR BOX IS THE REPORT. Read the PASS/FAIL lines in it. <
--
-- NEEDS: migration_production_docket.sql run; active TEST logins with Auth linked
-- for an exec, a coordinator, an accountant, a Production Executive and an
-- Estimation Executive, and an owner login.
-- ============================================================

DO $verify$
DECLARE
  v_exec integer; v_exec_uid uuid;
  v_sc   integer; v_sc_uid   uuid;
  v_acc  integer; v_acc_uid  uuid;
  v_own  integer; v_own_uid  uuid;
  v_prod integer; v_prod_uid uuid;
  v_est  integer; v_est_uid  uuid;
  o2 integer; v_lead2 integer;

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
  SELECT id, auth_user_id INTO v_prod, v_prod_uid FROM employees
   WHERE role = 'production_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_est, v_est_uid FROM employees
   WHERE role = 'estimation_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  IF v_exec IS NULL OR v_sc IS NULL OR v_acc IS NULL OR v_own IS NULL OR v_prod IS NULL OR v_est IS NULL THEN
    RAISE EXCEPTION 'SETUP: need active TEST logins for an exec, a coordinator, an accountant, a Production Executive and an Estimation Executive, and an owner login.';
  END IF;
  INSERT INTO docket_colours (name, sort_order) VALUES ('Verify colour', 9998), ('Verify colour 2', 9999) ON CONFLICT (name) DO NOTHING;
  SELECT id INTO v_eng FROM site_engineers WHERE is_active ORDER BY sort_order, id LIMIT 1;

  UPDATE employees SET coordinator_id = v_sc WHERE id = v_exec;
  UPDATE post_sales_settings SET live_from = now() - interval '1 minute';
  INSERT INTO employee_preferences (employee_id, show_test_accounts) VALUES (v_own, true)
  ON CONFLICT (employee_id) DO UPDATE SET show_test_accounts = true;

  INSERT INTO parties (party_type, name, mobile, created_by)
  VALUES ('client', 'Production docket verify client', '9000000003', v_exec) RETURNING id INTO v_client;
  INSERT INTO sites (locality, discovered_by) VALUES ('Production docket verify site', v_exec) RETURNING id INTO v_site;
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

  PERFORM pg_temp.act_as(v_sc_uid);
  PERFORM order_record_visit(o, v_visit, v_today, v_eng, 'Plaster', 'partial', NULL, false, NULL, NULL, NULL, false);
  PERFORM set_config('role', 'none', true);

  PERFORM pg_temp.act_as(v_sc_uid);
  PERFORM order_record_visit(o, NULL, v_today, v_eng, 'Flooring', 'yes', NULL, true, NULL, NULL, NULL, false);
  PERFORM set_config('role', 'none', true);

  -- ================= the final measurement is saved =================
  PERFORM pg_temp.act_as(v_sc_uid);
  PERFORM order_record_measurement(o, v_today, v_eng, 6, true, false, 'verify');
  PERFORM set_config('role', 'none', true);

  SELECT count(*) INTO v_int FROM notifications WHERE employee_id = v_prod AND kind = 'order_measured' AND lead_id = v_lead AND seen_at IS NULL;
  lines := lines || format('%s T02 the Production Executive is told the measurement is in (%s alert)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);
  SELECT count(*) INTO v_int FROM notifications WHERE employee_id IN (v_exec, v_acc, v_est) AND kind = 'order_measured' AND lead_id = v_lead;
  lines := lines || format('%s T03 nobody else gets that alert (%s)', CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);

  PERFORM pg_temp.act_as(v_prod_uid);
  SELECT * INTO v_rec FROM docket_queue() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T04 the deal is on her docket list (windows %s, frost %s)',
    CASE WHEN v_rec.order_id = o AND v_rec.windows = 6 AND v_rec.frost_glass THEN 'PASS' ELSE 'FAIL' END, v_rec.windows, v_rec.frost_glass);

  PERFORM pg_temp.act_as(v_exec_uid);
  SELECT count(*) INTO v_int FROM docket_queue();
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T05 an exec gets an empty docket list (%s)', CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);

  -- ================= before the measurement =================
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type, office_territory, current_stage)
  VALUES (v_site, v_client, v_exec, v_exec, 'scanning', 'ludhiana', 'negotiation') RETURNING id INTO v_lead2;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE leads SET current_stage = 'won', order_value = 100000 WHERE id = v_lead2;
  SELECT id INTO o2 FROM orders WHERE lead_id = v_lead2;
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o2, 'ttc', ARRAY['Verify colour'], 6, true, 2);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T06 no docket before the final measurement (%s)', CASE WHEN v_err LIKE '%measurement for this order is not in yet%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  -- ================= who =================
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_exec_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY['Verify colour'], 6, true, 2);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T07 the exec cannot make it (%s)', CASE WHEN v_err LIKE 'Only the Production Executive%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY['Verify colour'], 6, true, 2);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T08 the coordinator cannot make it (%s)', CASE WHEN v_err LIKE 'Only the Production Executive%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_est_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY['Verify colour'], 6, true, 2);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T09 the Estimation Executive cannot make it (%s)', CASE WHEN v_err LIKE 'Only the Production Executive%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  -- ================= the input rules =================
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o, 'air', ARRAY['Verify colour'], 6, true, 2);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T10 shipping must be TTC or Quick Ship (%s)', CASE WHEN v_err LIKE 'Pick the shipping%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY['Not a colour'], 6, true, 2);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T11 every colour must be on the list (%s)', CASE WHEN v_err LIKE 'Pick the colours from the list%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY[]::text[], 6, true, 0);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T11b at least one colour is needed (%s)', CASE WHEN v_err LIKE 'Pick at least one colour%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY['Verify colour', 'Not a colour'], 6, true, 0);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T11c one unknown colour among good ones is refused (%s)', CASE WHEN v_err LIKE 'Pick the colours from the list%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY['Verify colour'], 0, true, 0);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T12 zero windows refused (%s)', CASE WHEN v_err LIKE 'Enter the total number of windows%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY['Verify colour'], 6, NULL, 2);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T13 MS must be answered (%s)', CASE WHEN v_err LIKE 'Say whether MS is used%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY['Verify colour'], 6, true, NULL);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T14 submerge windows must be answered (%s)', CASE WHEN v_err LIKE 'Enter how many submerge windows%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY['Verify colour'], 6, true, 7);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T15 submerge cannot be more than the total (%s)', CASE WHEN v_err LIKE 'Submerge windows can%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  -- ================= the real one =================
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o, 'ttc', ARRAY['Verify colour 2', 'Verify colour', 'Verify colour'], 6, true, 0);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  SELECT count(*) INTO v_int FROM order_dockets WHERE order_id = o AND shipping_type = 'ttc' AND colours = ARRAY['Verify colour', 'Verify colour 2']
     AND total_windows = 6 AND ms_used AND submerge_windows = 0 AND made_by = v_prod;
  lines := lines || format('%s T16 the Production Executive makes it - two colours kept once each, in list order, 0 submerge windows (%s row, %s)', CASE WHEN v_err IS NULL AND v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int, COALESCE(v_err, 'ok'));

  SELECT count(*) INTO v_int FROM notifications WHERE employee_id = v_est AND kind = 'order_docket_made' AND lead_id = v_lead AND seen_at IS NULL;
  lines := lines || format('%s T17 the Estimation Executive is told (%s alert)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);
  SELECT count(*) INTO v_int FROM notifications WHERE employee_id IN (v_exec, v_sc, v_acc, v_prod) AND kind = 'order_docket_made' AND lead_id = v_lead;
  lines := lines || format('%s T18 nobody else gets that alert (%s)', CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);
  SELECT count(*) INTO v_int FROM notifications WHERE employee_id = v_prod AND kind = 'order_measured' AND lead_id = v_lead AND seen_at IS NOT NULL;
  lines := lines || format('%s T19 her "measurement is in" alert is marked seen (%s)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_make_docket(o, 'quick_ship', ARRAY['Verify colour'], 6, false, 1);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T20 a second one is refused (%s)', CASE WHEN v_err LIKE '%already made%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  PERFORM pg_temp.act_as(v_prod_uid);
  SELECT count(*) INTO v_int FROM docket_queue() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T21 the deal leaves her list (%s)', CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_exec_uid);
    INSERT INTO order_dockets (order_id, shipping_type, colours, total_windows, ms_used, submerge_windows) VALUES (o2, 'ttc', ARRAY['x'], 1, false, 0);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T22 nobody can write the table directly (%s)', CASE WHEN v_err LIKE '%permission denied%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  -- ================= the board =================
  PERFORM pg_temp.act_as(v_exec_uid);
  SELECT * INTO v_rec FROM orders_board() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T23 the exec reads the docket on the board (%s, %s windows)',
    CASE WHEN v_rec.docket->'colours'->>0 = 'Verify colour' AND jsonb_array_length(v_rec.docket->'colours') = 2 AND (v_rec.docket->>'total_windows')::int = 6 THEN 'PASS' ELSE 'FAIL' END,
    v_rec.docket->>'shipping_type', v_rec.docket->>'total_windows');

  PERFORM pg_temp.act_as(v_est_uid);
  SELECT * INTO v_rec FROM orders_board() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T24 the Estimation Executive reads it too', CASE WHEN v_rec.docket->'colours'->>1 = 'Verify colour 2' THEN 'PASS' ELSE 'FAIL' END);

  PERFORM pg_temp.act_as(v_acc_uid);
  SELECT * INTO v_rec FROM orders_board() WHERE order_id = o;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T25 the accountant gets none of it', CASE WHEN v_rec.docket IS NULL THEN 'PASS' ELSE 'FAIL' END);

  -- ================= corrections =================
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_exec_uid);
    PERFORM order_correct_docket(o, 'ttc', ARRAY['Verify colour'], 6, true, 1);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T26 the exec cannot correct it (%s)', CASE WHEN v_err LIKE 'Only the Production Executive%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_prod_uid);
    PERFORM order_correct_docket(o, 'quick_ship', ARRAY['Verify colour'], 6, false, 2);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  SELECT count(*) INTO v_int FROM order_dockets WHERE order_id = o AND shipping_type = 'quick_ship' AND NOT ms_used
     AND submerge_windows = 2 AND corrected_by = v_prod AND corrected_at IS NOT NULL AND made_by = v_prod;
  lines := lines || format('%s T27 the Production Executive corrects it; who and when are kept (%s)', CASE WHEN v_err IS NULL AND v_int = 1 THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_err, 'ok'));

  SELECT count(*) INTO v_int FROM notifications WHERE kind = 'order_docket_made' AND lead_id = v_lead;
  lines := lines || format('%s T28 a correction does not alert anyone again (%s alert in all)', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  -- ================= report =================
  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'PRODUCTION DOCKET VERIFY — % failed\n%\n(rolled back on purpose — nothing was saved)', n_fail, array_to_string(lines, E'\n');
END
$verify$;
