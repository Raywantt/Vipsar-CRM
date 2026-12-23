-- ============================================================
-- VERIFY: migration_orders_simplify.sql, as REAL sessions (post-sales, 2026-12-23)
--
--   1. the booking step is a yes: order_record_booking(order) saves no figure,
--      is once-only, and only the accountant / an owner may call it
--   2. order_undo_booking(order): owner only, and refused once a visit exists
--   3. order_cancel_visit(order, visit): the order's coordinator or an owner
--   4. order_record_visit(): the next visit is optional, but never half of one
--
-- Same shape as verify_orders_board.sql: switch to the `authenticated` role and
-- set the JWT `sub` to a test login's Auth user id. NOTHING IS SAVED: one DO
-- block that ends by raising an error on purpose, which rolls back every row it
-- created and everything it borrowed.
--
--   > THE RED ERROR BOX IS THE REPORT. Read the PASS/FAIL lines in it. <
--
-- NEEDS: migration_orders_simplify.sql run; active TEST logins with Auth linked
-- for a sales_executive, a sales_coordinator and an accountant; an owner login.
--
-- RUN: paste into the Supabase SQL Editor, press Run, copy the whole error
-- message back.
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
  VALUES ('client', 'Orders simplify verify client', '9000000003', v_exec) RETURNING id INTO v_client;
  INSERT INTO sites (locality, discovered_by) VALUES ('Orders simplify verify site', v_exec) RETURNING id INTO v_site;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type,
                     office_territory, current_stage)
  VALUES (v_site, v_client, v_exec, v_exec, 'scanning', 'ludhiana', 'negotiation') RETURNING id INTO v_lead;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE leads SET current_stage = 'won', order_value = 500000 WHERE id = v_lead;
  SELECT id INTO o FROM orders WHERE lead_id = v_lead;
  lines := lines || format('%s T01 the Won trigger opened an order (%s)', CASE WHEN o IS NOT NULL THEN 'PASS' ELSE 'FAIL' END, o);

  -- ================= who may say "received" =================
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_exec_uid); PERFORM order_record_booking(o);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T02 exec cannot mark it received (%s)', CASE WHEN v_err LIKE 'Only the accountant%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid); PERFORM order_record_booking(o);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T03 coordinator cannot mark it received (%s)', CASE WHEN v_err LIKE 'Only the accountant%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_acc_uid); PERFORM order_record_booking(o);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  SELECT booking_recorded_at, booking_recorded_by, booking_amount, booking_mode INTO v_rec FROM orders WHERE id = o;
  lines := lines || format('%s T04 accountant says yes: recorded by her, with no amount or mode (%s)',
    CASE WHEN v_err IS NULL AND v_rec.booking_recorded_at IS NOT NULL AND v_rec.booking_recorded_by = v_acc
              AND v_rec.booking_amount IS NULL AND v_rec.booking_mode IS NULL THEN 'PASS' ELSE 'FAIL' END, COALESCE(v_err, 'ok'));

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_acc_uid); PERFORM order_record_booking(o);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T05 a second yes is refused (%s)', CASE WHEN v_err LIKE '%already marked received%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  -- ================= documents, first visit =================
  PERFORM pg_temp.act_as(v_sc_uid);
  PERFORM order_tick_document(o, 'joinery_details', true);
  PERFORM order_tick_document(o, 'design_sheet', true);
  SELECT id INTO v_visit FROM order_set_first_visit(o, v_tom, v_eng);
  PERFORM set_config('role', 'none', true);
  SELECT count(*) INTO v_int FROM order_visits WHERE order_id = o AND status = 'planned';
  lines := lines || format('%s T06 coordinator ticked both documents and set the first visit (%s planned)',
    CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  -- ================= undo and cancel =================
  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_own_uid); PERFORM order_undo_booking(o);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T07 owner cannot undo the booking while a visit is planned (%s)',
    CASE WHEN v_err LIKE '%can''t be undone%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_exec_uid); PERFORM order_cancel_visit(o, v_visit);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T08 the exec cannot cancel the visit (%s)',
    CASE WHEN v_err LIKE 'Only the order%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid); PERFORM order_cancel_visit(o, v_visit);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  SELECT count(*) INTO v_int FROM order_visits WHERE order_id = o;
  lines := lines || format('%s T09 the coordinator cancels the planned visit: gone from the plan (%s rows left, %s)',
    CASE WHEN v_err IS NULL AND v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int, COALESCE(v_err, 'ok'));

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_sc_uid); PERFORM order_cancel_visit(o, v_visit);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T10 cancelling it twice is refused (%s)',
    CASE WHEN v_err LIKE '%already been recorded, moved or cancelled%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_acc_uid); PERFORM order_undo_booking(o);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T11 the accountant cannot undo her own yes (%s)',
    CASE WHEN v_err LIKE 'Only an owner%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN PERFORM pg_temp.act_as(v_own_uid); PERFORM order_undo_booking(o);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  SELECT booking_recorded_at, booking_recorded_by INTO v_rec FROM orders WHERE id = o;
  lines := lines || format('%s T12 owner undoes it once no visit is left: waiting again (%s)',
    CASE WHEN v_err IS NULL AND v_rec.booking_recorded_at IS NULL AND v_rec.booking_recorded_by IS NULL THEN 'PASS' ELSE 'FAIL' END,
    COALESCE(v_err, 'ok'));

  -- ================= the next visit is optional =================
  PERFORM pg_temp.act_as(v_acc_uid); PERFORM order_record_booking(o); PERFORM set_config('role', 'none', true);
  PERFORM pg_temp.act_as(v_sc_uid); PERFORM order_set_first_visit(o, v_today, v_eng);
  SELECT id INTO v_visit FROM order_visits WHERE order_id = o AND status = 'planned';
  PERFORM set_config('role', 'none', true);

  v_err := NULL;
  BEGIN
    PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_record_visit(o, v_visit, v_today, v_eng, 'Plaster', 'partial', NULL, false, NULL, v_tom, NULL, false);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  lines := lines || format('%s T13 a next date without an engineer is refused (%s)',
    CASE WHEN v_err LIKE 'For the next visit%' THEN 'PASS' ELSE 'FAIL' END, v_err);

  v_err := NULL;
  BEGIN
    PERFORM pg_temp.act_as(v_sc_uid);
    PERFORM order_record_visit(o, v_visit, v_today, v_eng, 'Plaster', 'partial', NULL, false, NULL, NULL, NULL, false);
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM; END;
  PERFORM set_config('role', 'none', true);
  SELECT count(*) INTO v_int FROM order_visits WHERE order_id = o AND status = 'planned';
  SELECT count(*) INTO n_fail FROM order_visits WHERE order_id = o AND status = 'done' AND NOT next_visit_unknown;
  lines := lines || format('%s T14 not ready with NO next visit saves, plans nothing, and sets no "not known" flag (%s planned, %s done, %s)',
    CASE WHEN v_err IS NULL AND v_int = 0 AND n_fail = 1 THEN 'PASS' ELSE 'FAIL' END, v_int, n_fail, COALESCE(v_err, 'ok'));

  -- ================= report =================
  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'ORDERS SIMPLIFY VERIFY — % failed\n%\n(rolled back on purpose — nothing was saved)', n_fail, array_to_string(lines, E'\n');
END
$verify$;
