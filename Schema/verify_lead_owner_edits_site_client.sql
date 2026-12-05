-- ============================================================
-- VERIFY: migration_lead_owner_edits_site_client.sql, as a REAL session
--
-- Impersonates the test exec the same way verify_manager_team_activity.sql
-- does (the `authenticated` role + the JWT's `sub`), so current_employee_id()
-- and every policy evaluate exactly as in the app.
--
-- Builds a lead the way a reassignment leaves it: the site and client were
-- found/created by SOMEONE ELSE (another test login), the lead is now owned
-- by the test exec. Then, as the exec:
--   T1 updating the site's pincode changes 1 row        (the fix)
--   T2 updating the client's name changes 1 row         (the fix)
--   T3 an ARCHITECT who is the lead's main party: 0 rows (deliberately not widened)
--   T4 a site on someone else's lead: 0 rows             (no leak)
--   T5 a client on someone else's lead: 0 rows           (no leak)
--
-- NOTHING IS SAVED. It all runs in one DO block that ends by raising an error
-- on purpose, which rolls back every row it made.
-- ► THE RED ERROR BOX IS THE REPORT. ◄
--
-- NEEDS: the migration already run; an active TEST sales_executive login with
-- a Supabase Auth user, and any other active test employee.
--
-- RUN: paste into the Supabase SQL Editor, press Run, copy the whole error
-- message back.
-- ============================================================

DO $verify$
DECLARE
  v_exec_id  integer;  v_exec_uid uuid;
  v_other_id integer;
  v_client   integer;  v_site   integer;  v_lead   integer;
  v_arch     integer;  v_site2  integer;  v_lead2  integer;
  v_oclient  integer;  v_osite  integer;  v_olead  integer;
  v_int      integer;
  lines  text[] := ARRAY[]::text[];
  n_fail integer;
BEGIN
  -- ================= setup (as postgres) =================
  SELECT id, auth_user_id INTO v_exec_id, v_exec_uid FROM employees
   WHERE role = 'sales_executive' AND is_test_account AND is_active AND auth_user_id IS NOT NULL
   ORDER BY id LIMIT 1;
  SELECT id INTO v_other_id FROM employees
   WHERE is_test_account AND is_active AND id <> COALESCE(v_exec_id, -1)
   ORDER BY id LIMIT 1;
  IF v_exec_id IS NULL OR v_other_id IS NULL THEN
    RAISE EXCEPTION 'SETUP: need an active TEST sales_executive login and one other active test employee.';
  END IF;

  -- A reassigned lead: site + client belong to v_other, the lead to the exec.
  INSERT INTO parties (party_type, name, created_by) VALUES ('client', 'Lead-owner verify client', v_other_id) RETURNING id INTO v_client;
  INSERT INTO sites (locality, discovered_by) VALUES ('Lead-owner verify site', v_other_id) RETURNING id INTO v_site;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type, office_territory, current_stage)
  VALUES (v_site, v_client, v_exec_id, v_other_id, 'scanning', 'ludhiana', 'calling') RETURNING id INTO v_lead;

  -- The exec's lead whose main party is an ARCHITECT someone else added.
  INSERT INTO parties (party_type, name, created_by) VALUES ('architect', 'Lead-owner verify architect', v_other_id) RETURNING id INTO v_arch;
  INSERT INTO sites (locality, discovered_by) VALUES ('Lead-owner verify site 2', v_other_id) RETURNING id INTO v_site2;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type, office_territory, current_stage)
  VALUES (v_site2, v_arch, v_exec_id, v_other_id, 'scanning', 'ludhiana', 'calling') RETURNING id INTO v_lead2;

  -- Someone else's lead entirely.
  INSERT INTO parties (party_type, name, created_by) VALUES ('client', 'Lead-owner verify other client', v_other_id) RETURNING id INTO v_oclient;
  INSERT INTO sites (locality, discovered_by) VALUES ('Lead-owner verify other site', v_other_id) RETURNING id INTO v_osite;
  INSERT INTO leads (site_id, party_id, owner_employee_id, created_by_employee_id, source_type, office_territory, current_stage)
  VALUES (v_osite, v_oclient, v_other_id, v_other_id, 'scanning', 'ludhiana', 'calling') RETURNING id INTO v_olead;

  -- ================= as the exec =================
  PERFORM set_config('request.jwt.claim.sub', v_exec_uid::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_exec_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);

  WITH u AS (UPDATE sites SET pincode = '141001' WHERE id = v_site RETURNING 1) SELECT count(*) INTO v_int FROM u;
  lines := lines || format('%s T1 exec sets the pincode on their reassigned lead''s site (%s row)',
    CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  WITH u AS (UPDATE parties SET name = 'Lead-owner verify client (edited)' WHERE id = v_client RETURNING 1) SELECT count(*) INTO v_int FROM u;
  lines := lines || format('%s T2 exec edits their reassigned lead''s client (%s row)',
    CASE WHEN v_int = 1 THEN 'PASS' ELSE 'FAIL' END, v_int);

  WITH u AS (UPDATE parties SET name = 'renamed' WHERE id = v_arch RETURNING 1) SELECT count(*) INTO v_int FROM u;
  lines := lines || format('%s T3 exec cannot rename an architect someone else added (%s rows)',
    CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);

  WITH u AS (UPDATE sites SET pincode = '000000' WHERE id = v_osite RETURNING 1) SELECT count(*) INTO v_int FROM u;
  lines := lines || format('%s T4 exec cannot edit a site on someone else''s lead (%s rows)',
    CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);

  WITH u AS (UPDATE parties SET name = 'renamed' WHERE id = v_oclient RETURNING 1) SELECT count(*) INTO v_int FROM u;
  lines := lines || format('%s T5 exec cannot edit a client on someone else''s lead (%s rows)',
    CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, v_int);

  PERFORM set_config('role', 'none', true);

  -- ================= report (rolls everything back) =================
  SELECT count(*) INTO n_fail FROM unnest(lines) x WHERE x LIKE 'FAIL%';
  RAISE EXCEPTION E'VERIFY lead_owner_update — % FAIL, % PASS (nothing saved)\n%',
    n_fail, array_length(lines, 1) - n_fail, array_to_string(lines, E'\n');
END
$verify$;
