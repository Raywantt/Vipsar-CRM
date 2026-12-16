-- ============================================================
-- VERIFY: migration_business_lines.sql, as REAL sessions
--
-- Same method as verify_manager_team_activity.sql: it impersonates logins (the
-- `authenticated` role + the JWT's `sub`) so every policy evaluates as in the
-- app, and sends the `x-vip-business` header the way the app will.
--
-- NOTHING IS SAVED. It all runs in one DO block that ends by raising an error
-- on purpose, which undoes every row it made and every employee it changed.
-- ► THE RED ERROR BOX IS THE REPORT. ◄
--
-- NEEDS: migration_business_lines.sql already run; the test logins for a
-- sales_executive and a sales_manager.
--
-- RUN: paste into the Supabase SQL Editor, press Run, copy the whole error
-- message back.
-- ============================================================

DO $verify$
DECLARE
  v_owner_id integer;  v_owner_uid uuid;
  v_exec_id  integer;  v_exec_uid  uuid;
  v_mgr_id   integer;  v_mgr_uid   uuid;
  v_client integer; v_site integer; v_lead integer; v_act integer;
  v_int integer; v_int2 integer; v_int3 integer; v_int4 integer;
  v_text text;
  lines  text[] := ARRAY[]::text[];
  n_fail integer;
BEGIN
  -- ================= 1. nothing that exists today changed =================
  -- Every old record is 'tostem' and every person works in Tostem, so a request
  -- with no header (today's app) passes the new rule for every row.
  SELECT (SELECT count(*) FROM leads WHERE business <> 'tostem')
       + (SELECT count(*) FROM activities WHERE business <> 'tostem')
       + (SELECT count(*) FROM follow_ups WHERE business <> 'tostem')
       + (SELECT count(*) FROM stage_history WHERE business <> 'tostem')
       + (SELECT count(*) FROM targets WHERE business <> 'tostem') INTO v_int;
  SELECT count(*) INTO v_int2 FROM employees WHERE NOT ('tostem' = ANY(businesses));
  lines := lines || format('%s T1 every existing record is Tostem (%s others) and everyone works in Tostem (%s who don''t)',
    CASE WHEN v_int = 0 AND v_int2 = 0 THEN 'PASS' ELSE 'FAIL' END, v_int, v_int2);

  SELECT count(*) INTO v_int FROM pg_policies WHERE schemaname = 'public' AND policyname = 'business_scope';
  lines := lines || format('%s T2 the rule is on 13 tables (%s)', CASE WHEN v_int = 13 THEN 'PASS' ELSE 'FAIL' END, v_int);

  SELECT count(*), string_agg(name, ', ' ORDER BY name) INTO v_int, v_text
    FROM employees WHERE cardinality(businesses) > 1;
  lines := lines || format('%s T3 the people in both: %s', CASE WHEN v_int = 3 THEN 'PASS' ELSE 'FAIL' END, v_text);

  -- ================= setup (rolled back) =================
  SELECT id, auth_user_id INTO v_owner_id, v_owner_uid FROM employees
   WHERE role = 'owner' AND is_active AND cardinality(businesses) > 1 AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_exec_id, v_exec_uid FROM employees
   WHERE role = 'sales_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_mgr_id, v_mgr_uid FROM employees
   WHERE role = 'sales_manager' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  IF v_owner_id IS NULL OR v_exec_id IS NULL OR v_mgr_id IS NULL THEN
    RAISE EXCEPTION 'SETUP: need an owner in both, and active test logins for a sales_executive and a sales_manager.';
  END IF;
  -- The test executive becomes a Seaform-only person for this run.
  UPDATE employees SET coordinator_id = NULL, manager_id = NULL, businesses = '{seaform}' WHERE id = v_exec_id;
  -- So the owner can see the test login's rows.
  INSERT INTO employee_preferences (employee_id, show_test_accounts) VALUES (v_owner_id, true)
    ON CONFLICT (employee_id) DO UPDATE SET show_test_accounts = true;

  -- ================= the owner creates a Seaform lead =================
  PERFORM set_config('request.jwt.claim.sub', v_owner_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.headers', '{"x-vip-business":"seaform"}', true);

  INSERT INTO parties (party_type, name, created_by) VALUES ('client', 'Business-line verify client', v_owner_id) RETURNING id INTO v_client;
  INSERT INTO sites (locality, discovered_by) VALUES ('Business-line verify site', v_owner_id) RETURNING id INTO v_site;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type, current_stage)
  VALUES (v_site, v_client, v_exec_id, v_owner_id, 'scanning', 'calling') RETURNING id INTO v_lead;
  SELECT business INTO v_text FROM leads WHERE id = v_lead;
  lines := lines || format('%s T4 a lead created on the Seaform side is labelled %s', CASE WHEN v_text = 'seaform' THEN 'PASS' ELSE 'FAIL' END, v_text);

  SELECT count(*) INTO v_int FROM leads;              -- header: seaform
  PERFORM set_config('request.headers', '{"x-vip-business":"tostem"}', true);
  SELECT count(*) INTO v_int2 FROM leads WHERE id = v_lead;
  PERFORM set_config('request.headers', '', true);
  SELECT count(*) INTO v_int3 FROM leads WHERE id = v_lead;
  PERFORM set_config('request.headers', '{"x-vip-business":"both"}', true);
  SELECT count(*) INTO v_int4 FROM leads WHERE id = v_lead;
  lines := lines || format('%s T5 owner: Seaform side shows %s lead; Tostem side %s; no header %s; Both %s',
    CASE WHEN v_int = 1 AND v_int2 = 0 AND v_int3 = 0 AND v_int4 = 1 THEN 'PASS' ELSE 'FAIL' END, v_int, v_int2, v_int3, v_int4);

  -- The dashboard's database summaries obey it too.
  PERFORM set_config('request.headers', '{"x-vip-business":"tostem"}', true);
  SELECT count(*) INTO v_int2 FROM leads_needing_attention(now() + interval '60 days', current_date + 60, 0) n WHERE n.lead_id = v_lead;
  PERFORM set_config('request.headers', '{"x-vip-business":"seaform"}', true);
  SELECT count(*) INTO v_int3 FROM leads_needing_attention(now() + interval '60 days', current_date + 60, 0) n WHERE n.lead_id = v_lead;
  lines := lines || format('%s T6 dashboard summary: Tostem side leaves it out (%s); Seaform side includes it (%s)',
    CASE WHEN v_int2 = 0 AND v_int3 >= 1 THEN 'PASS' ELSE 'FAIL' END, v_int2, v_int3);

  -- Writes that must be refused.
  PERFORM set_config('request.headers', '{"x-vip-business":"both"}', true);
  BEGIN
    INSERT INTO leads (site_id, party_id, owner_employee_id, source_type, current_stage)
    VALUES (v_site, v_client, v_owner_id, 'scanning', 'calling');
    lines := lines || 'FAIL T7 a lead was created while on Both'::text;
  EXCEPTION WHEN raise_exception THEN
    lines := lines || format('PASS T7 creating a lead on Both is refused: %s', SQLERRM);
  END;

  PERFORM set_config('request.headers', '{"x-vip-business":"seaform"}', true);
  BEGIN
    UPDATE leads SET owner_employee_id = v_mgr_id WHERE id = v_lead;
    lines := lines || 'FAIL T8 a Seaform lead was given to a Tostem-only person'::text;
  EXCEPTION WHEN raise_exception THEN
    lines := lines || format('PASS T8 giving it to a Tostem-only person is refused: %s', SQLERRM);
  END;
  BEGIN
    UPDATE leads SET business = 'tostem' WHERE id = v_lead;
    lines := lines || 'FAIL T9 a lead was moved between businesses'::text;
  EXCEPTION WHEN raise_exception THEN
    lines := lines || format('PASS T9 moving a lead between businesses is refused: %s', SQLERRM);
  END;

  INSERT INTO stage_history (lead_id, stage, changed_by) VALUES (v_lead, 'calling', v_owner_id);
  SELECT count(*) INTO v_int FROM stage_history WHERE lead_id = v_lead AND business = 'seaform';
  lines := lines || format('%s T10 the lead''s history takes the lead''s label (%s row)', CASE WHEN v_int >= 1 THEN 'PASS' ELSE 'FAIL' END, v_int);
  PERFORM set_config('role', 'none', true);

  -- ================= the Seaform executive, on an app that sends no header =================
  PERFORM set_config('request.headers', '', true);
  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  INSERT INTO activities (employee_id, lead_id, activity_type, notes)
  VALUES (v_exec_id, v_lead, 'call', 'business-line verify') RETURNING id INTO v_act;
  SELECT business INTO v_text FROM activities WHERE id = v_act;
  SELECT count(*) INTO v_int FROM leads WHERE business = 'tostem';
  SELECT count(*) INTO v_int2 FROM leads WHERE id = v_lead;
  SELECT count(*) INTO v_int3 FROM employees WHERE id = v_exec_id;
  lines := lines || format('%s T11 Seaform executive: sees own lead (%s) and own account (%s), 0 Tostem leads (%s), logs a %s activity',
    CASE WHEN v_int = 0 AND v_int2 = 1 AND v_int3 = 1 AND v_text = 'seaform' THEN 'PASS' ELSE 'FAIL' END, v_int2, v_int3, v_int, v_text);
  PERFORM set_config('role', 'none', true);

  -- ================= a Tostem-only person cannot peek =================
  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.headers', '{"x-vip-business":"seaform"}', true);
  SELECT count(*) INTO v_int FROM leads WHERE id = v_lead;
  SELECT count(*) INTO v_int2 FROM activities WHERE business = 'seaform';
  SELECT count(*) INTO v_int3 FROM employees WHERE id = v_exec_id;
  lines := lines || format('%s T12 Tostem-only person asking for Seaform: %s leads, %s activities, %s Seaform people',
    CASE WHEN v_int = 0 AND v_int2 = 0 AND v_int3 = 0 THEN 'PASS' ELSE 'FAIL' END, v_int, v_int2, v_int3);
  PERFORM set_config('role', 'none', true);

  -- ================= report (undoes everything) =================
  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'\n=== verify_business_lines: % FAIL ===\n%\n(nothing was saved — this error is the report)',
    n_fail, array_to_string(lines, E'\n');
END
$verify$;
