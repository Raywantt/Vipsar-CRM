-- ============================================================
-- VERIFY: migration_other_business_leads.sql, as a REAL session (the owner's)
--
-- NOTHING IS SAVED: one DO block that ends by raising an error on purpose,
-- which undoes every row it made.
-- ► THE RED ERROR BOX IS THE REPORT. ◄
-- NEEDS: migration_other_business_leads.sql run; an owner who works in both.
-- ============================================================

DO $verify$
DECLARE
  v_owner_id integer; v_owner_uid uuid;
  v_ca integer; v_cb integer; v_cc integer; v_sa integer; v_sb integer; v_sc integer;
  v_a integer; v_b integer; v_c integer; v_d integer;
  v_n integer; v_text text;
  lines text[] := ARRAY[]::text[];
  n_fail integer;
BEGIN
  SELECT id, auth_user_id INTO v_owner_id, v_owner_uid FROM employees
   WHERE role = 'owner' AND is_active AND cardinality(businesses) > 1 AND auth_user_id IS NOT NULL ORDER BY id LIMIT 1;
  IF v_owner_id IS NULL THEN RAISE EXCEPTION 'SETUP: need an owner who works in both businesses.'; END IF;
  INSERT INTO employee_preferences (employee_id, show_test_accounts) VALUES (v_owner_id, true)
    ON CONFLICT (employee_id) DO UPDATE SET show_test_accounts = true;

  PERFORM set_config('request.jwt.claim.sub', v_owner_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);

  -- The same person entered twice, under different names, in each business;
  -- plus a stranger and a second Tostem lead for the same Tostem client.
  INSERT INTO parties (party_type, name, mobile, created_by) VALUES ('client', 'Verify Same Person', '+91 98140 33999', v_owner_id) RETURNING id INTO v_ca;
  INSERT INTO parties (party_type, name, mobile, created_by) VALUES ('client', 'Verify S. Person - SEAFORM', '9814033999', v_owner_id) RETURNING id INTO v_cb;
  INSERT INTO parties (party_type, name, mobile, created_by) VALUES ('client', 'Verify Stranger', '9814033888', v_owner_id) RETURNING id INTO v_cc;
  INSERT INTO sites (locality, discovered_by) VALUES ('Verify site A', v_owner_id) RETURNING id INTO v_sa;
  INSERT INTO sites (locality, discovered_by) VALUES ('Verify site B', v_owner_id) RETURNING id INTO v_sb;
  INSERT INTO sites (locality, discovered_by) VALUES ('Verify site C', v_owner_id) RETURNING id INTO v_sc;

  PERFORM set_config('request.headers', '', true);
  INSERT INTO leads (site_id, party_id, owner_employee_id, source_type) VALUES (v_sa, v_ca, v_owner_id, 'scanning') RETURNING id INTO v_a;
  INSERT INTO leads (site_id, party_id, owner_employee_id, source_type) VALUES (v_sc, v_cc, v_owner_id, 'scanning') RETURNING id INTO v_c;
  INSERT INTO leads (site_id, party_id, owner_employee_id, source_type) VALUES (v_sa, v_ca, v_owner_id, 'scanning') RETURNING id INTO v_d;
  PERFORM set_config('request.headers', '{"x-vip-business":"seaform"}', true);
  INSERT INTO leads (site_id, party_id, owner_employee_id, source_type) VALUES (v_sb, v_cb, v_owner_id, 'seaform') RETURNING id INTO v_b;
  PERFORM set_config('request.headers', '', true);

  SELECT count(*) INTO v_n FROM other_business_leads(v_a) WHERE business = 'seaform';
  lines := lines || format('%s T1 the Tostem lead sees the same person''s Seaform lead (matched by mobile, different record): %s', CASE WHEN v_n = 1 THEN 'PASS' ELSE 'FAIL' END, v_n);

  SELECT count(*) INTO v_n FROM other_business_leads(v_b) WHERE business = 'tostem';
  lines := lines || format('%s T2 the Seaform lead sees the Tostem leads of that person (both of them): %s', CASE WHEN v_n = 2 THEN 'PASS' ELSE 'FAIL' END, v_n);

  SELECT count(*) INTO v_n FROM other_business_leads(v_c);
  lines := lines || format('%s T3 an unrelated person is not tagged: %s', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);

  SELECT count(*) INTO v_n FROM other_business_leads(v_a) WHERE business = 'tostem';
  lines := lines || format('%s T4 a lead never lists leads of its OWN business: %s', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);

  SELECT count(*) INTO v_n FROM other_business_leads(-1);
  lines := lines || format('%s T5 a lead that does not exist returns nothing: %s', CASE WHEN v_n = 0 THEN 'PASS' ELSE 'FAIL' END, v_n);

  SELECT string_agg(a.attname, ',' ORDER BY a.attnum) INTO v_text
    FROM pg_proc p, unnest(p.proargnames) WITH ORDINALITY AS a(attname, attnum)
   WHERE p.proname = 'other_business_leads' AND a.attnum > 1;
  lines := lines || format('%s T6 it hands back only business, stage, owner name and date (%s)', CASE WHEN v_text = 'business,stage,owner_name,created_at' THEN 'PASS' ELSE 'FAIL' END, v_text);

  PERFORM set_config('role', 'none', true);
  PERFORM set_config('role', 'anon', true);
  BEGIN
    SELECT count(*) INTO v_n FROM other_business_leads(v_a);
    lines := lines || format('FAIL T7 a signed-out caller reached the function (%s rows)', v_n);
  EXCEPTION WHEN insufficient_privilege THEN
    lines := lines || 'PASS T7 a signed-out caller is refused'::text;
  END;
  PERFORM set_config('role', 'none', true);

  SELECT count(*) INTO n_fail FROM unnest(lines) l WHERE l LIKE 'FAIL%';
  RAISE EXCEPTION E'\n=== verify_other_business_leads: % FAIL ===\n%\n(nothing was saved — this error is the report)',
    n_fail, array_to_string(lines, E'\n');
END
$verify$;
