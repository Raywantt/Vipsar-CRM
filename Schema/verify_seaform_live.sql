-- ============================================================
-- VERIFY: migration_seaform_live.sql, as REAL sessions
--
-- Same method as verify_business_lines.sql. NOTHING IS SAVED: it is one DO
-- block that ends by raising an error on purpose, which undoes every row it
-- made and every employee it changed.
-- ► THE RED ERROR BOX IS THE REPORT. ◄
--
-- NEEDS: both migrations run; the test logins for a sales_executive and a
-- sales_manager.
-- ============================================================

DO $verify$
DECLARE
  v_owner_id integer;  v_owner_uid uuid;
  v_exec_id  integer;  v_exec_uid  uuid;
  v_mgr_id   integer;  v_mgr_uid   uuid;
  v_client integer; v_site integer; v_lead integer; v_tlead integer; v_tsite integer; v_outsider integer;
  v_int integer; v_int2 integer; v_int3 integer;
  v_text text;
  lines  text[] := ARRAY[]::text[];
  n_fail integer;
BEGIN
  SELECT id, auth_user_id INTO v_owner_id, v_owner_uid FROM employees
   WHERE role = 'owner' AND is_active AND cardinality(businesses) > 1 AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_exec_id, v_exec_uid FROM employees
   WHERE role = 'sales_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id, auth_user_id INTO v_mgr_id, v_mgr_uid FROM employees
   WHERE role = 'sales_manager' AND is_test_account AND is_active AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id INTO v_outsider FROM employees
   WHERE role = 'owner' AND is_active AND NOT ('seaform' = ANY(businesses)) ORDER BY id LIMIT 1;
  IF v_owner_id IS NULL OR v_exec_id IS NULL OR v_mgr_id IS NULL THEN
    RAISE EXCEPTION 'SETUP: need an owner in both, and active test logins for a sales_executive and a sales_manager.';
  END IF;
  -- The test executive becomes a Seaform-only person for this run.
  UPDATE employees SET coordinator_id = NULL, manager_id = NULL, businesses = '{seaform}' WHERE id = v_exec_id;
  INSERT INTO employee_preferences (employee_id, show_test_accounts) VALUES (v_owner_id, true)
    ON CONFLICT (employee_id) DO UPDATE SET show_test_accounts = true;

  -- ================= the owner, on the Seaform side =================
  PERFORM set_config('request.jwt.claim.sub', v_owner_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);

  PERFORM set_config('request.headers', '{"x-vip-business":"seaform"}', true);
  SELECT string_agg(name, ', ' ORDER BY sort_order) INTO v_text FROM products;
  PERFORM set_config('request.headers', '', true);
  SELECT count(*) INTO v_int FROM products;
  lines := lines || format('%s T1 Seaform products: %s; Tostem still has its own %s',
    CASE WHEN v_text = 'Kitchen, Wardrobes' AND v_int = 10 THEN 'PASS' ELSE 'FAIL' END, v_text, v_int);

  PERFORM set_config('request.headers', '{"x-vip-business":"seaform"}', true);
  INSERT INTO parties (party_type, name, created_by) VALUES ('client', 'Seaform verify client', v_owner_id) RETURNING id INTO v_client;
  INSERT INTO sites (locality, discovered_by, discovered_via) VALUES ('Seaform verify site', v_owner_id, 'seaform') RETURNING id INTO v_site;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type)
  VALUES (v_site, v_client, v_exec_id, v_owner_id, 'seaform') RETURNING id INTO v_lead;
  SELECT current_stage INTO v_text FROM leads WHERE id = v_lead;
  lines := lines || format('%s T2 a new Seaform lead from the Seaform source starts at %s',
    CASE WHEN v_text = 'calling' THEN 'PASS' ELSE 'FAIL' END, v_text);

  BEGIN
    INSERT INTO leads (site_id, party_id, owner_employee_id, source_type) VALUES (v_site, v_client, v_exec_id, 'lixil');
    lines := lines || 'FAIL T3 a Lixil lead was created on Seaform'::text;
  EXCEPTION WHEN check_violation THEN
    lines := lines || 'PASS T3 a Lixil lead on Seaform is refused'::text;
  END;
  PERFORM set_config('request.headers', '', true);
  INSERT INTO sites (locality, discovered_by) VALUES ('Tostem verify site', v_owner_id) RETURNING id INTO v_tsite;
  BEGIN
    INSERT INTO leads (site_id, party_id, owner_employee_id, source_type) VALUES (v_tsite, v_client, v_mgr_id, 'seaform');
    lines := lines || 'FAIL T4 a Seaform-source lead was created on Tostem'::text;
  EXCEPTION WHEN check_violation THEN
    lines := lines || 'PASS T4 the Seaform source on a Tostem lead is refused'::text;
  END;
  INSERT INTO leads (site_id, party_id, owner_employee_id, source_type) VALUES (v_tsite, v_client, v_mgr_id, 'scanning') RETURNING id INTO v_tlead;
  SELECT current_stage INTO v_text FROM leads WHERE id = v_tlead;
  lines := lines || format('%s T5 a new Tostem lead still starts at %s', CASE WHEN v_text = 'calling' THEN 'PASS' ELSE 'FAIL' END, v_text);
  PERFORM set_config('role', 'none', true);

  -- ================= the Seaform executive =================
  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.headers', '{"x-vip-business":"seaform"}', true);

  BEGIN
    UPDATE leads SET current_stage = 'design_review' WHERE id = v_lead;
    lines := lines || 'PASS T6 a Seaform executive moves Calling to Design review (no RFQ gate)'::text;
  EXCEPTION WHEN check_violation THEN
    lines := lines || format('FAIL T6 forward move refused: %s', SQLERRM);
  END;
  BEGIN
    UPDATE leads SET current_stage = 'site_survey' WHERE id = v_lead;
    lines := lines || 'FAIL T7 a Seaform executive moved a lead backwards'::text;
  EXCEPTION WHEN check_violation THEN
    lines := lines || 'PASS T7 moving back to Site survey is refused'::text;
  END;
  BEGIN
    UPDATE leads SET current_stage = 'rfq' WHERE id = v_lead;
    lines := lines || 'FAIL T8 a Tostem stage was written on a Seaform lead'::text;
  EXCEPTION WHEN check_violation THEN
    lines := lines || 'PASS T8 a Tostem stage on a Seaform lead is refused'::text;
  END;
  BEGIN
    INSERT INTO activities (employee_id, lead_id, activity_type) VALUES (v_exec_id, v_lead, 'rfq_raised');
    lines := lines || 'FAIL T9 an RFQ was raised on a Seaform lead'::text;
  EXCEPTION WHEN check_violation THEN
    lines := lines || 'PASS T9 raising an RFQ on a Seaform lead is refused'::text;
  END;
  BEGIN
    UPDATE leads SET quote_value = 123456 WHERE id = v_lead;
    SELECT count(*) INTO v_int FROM leads WHERE id = v_lead AND quote_value = 123456;
    lines := lines || format('%s T10 the lead''s Seaform executive can type a quote value', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END);
  EXCEPTION WHEN OTHERS THEN
    lines := lines || format('FAIL T10 quote value refused: %s', SQLERRM);
  END;
  PERFORM set_config('role', 'none', true);

  -- ================= the Tostem manager: rules unchanged =================
  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mgr_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.headers', '', true);
  BEGIN
    UPDATE leads SET current_stage = 'presentation' WHERE id = v_tlead;
    SELECT count(*) INTO v_int FROM leads WHERE id = v_tlead AND current_stage = 'presentation';
    lines := lines || format('%s T11 Tostem: Calling to Presentation still works', CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END);
  EXCEPTION WHEN check_violation THEN
    lines := lines || format('FAIL T11 %s', SQLERRM);
  END;
  IF rfq_desk_is_live() THEN
    BEGIN
      UPDATE leads SET current_stage = 'negotiation' WHERE id = v_tlead;
      lines := lines || 'FAIL T12 Tostem: the RFQ gate let a lead through'::text;
    EXCEPTION WHEN check_violation THEN
      lines := lines || 'PASS T12 Tostem: the RFQ gate still holds'::text;
    END;
  ELSE
    lines := lines || 'PASS T12 (the RFQ desk is switched off, so there is no gate to test)'::text;
  END IF;
  PERFORM set_config('role', 'none', true);

  -- ================= alerts =================
  -- Alerts are written by database triggers while someone does something, so
  -- this runs as the owner working in Seaform (the app can't insert one itself).
  PERFORM set_config('request.jwt.claim.sub', v_owner_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.headers', '{"x-vip-business":"seaform"}', true);
  INSERT INTO notifications (employee_id, kind, lead_id) VALUES (v_owner_id, 'lead_assigned', v_lead);
  SELECT count(*) INTO v_int FROM notifications WHERE employee_id = v_owner_id AND lead_id = v_lead;
  IF v_outsider IS NOT NULL THEN
    INSERT INTO notifications (employee_id, kind, lead_id) VALUES (v_outsider, 'lead_assigned', v_lead);
    SELECT count(*) INTO v_int2 FROM notifications WHERE employee_id = v_outsider AND lead_id = v_lead;
    lines := lines || format('%s T13 a Seaform alert reaches someone in Seaform (%s) and not a Tostem-only owner (%s)',
      CASE WHEN v_int >= 1 AND v_int2 = 0 THEN 'PASS' ELSE 'FAIL' END, v_int, v_int2);
  ELSE
    lines := lines || format('%s T13 a Seaform alert reaches someone in Seaform (%s); no Tostem-only owner to test with',
      CASE WHEN v_int >= 1 THEN 'PASS' ELSE 'FAIL' END, v_int);
  END IF;

  SELECT count(*) INTO v_int FROM leads
   WHERE business = 'seaform' AND current_stage IN ('enquiry','showroom_visit','measurement','design','quote');
  lines := lines || format('%s T14 Seaform leads left on the old placeholder stages: %s',
    CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);

  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'\n=== verify_seaform_live: % FAIL ===\n%\n(nothing was saved — this error is the report)',
    n_fail, array_to_string(lines, E'\n');
END
$verify$;
