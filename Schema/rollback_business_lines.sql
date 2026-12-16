-- ============================================================
-- UNDO migration_business_lines.sql. Only needed if something is wrong.
--
-- Refuses to run once any Seaform record exists: dropping the label then would
-- pour Seaform's records into Tostem's figures.
-- ============================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM leads WHERE business <> 'tostem')
     OR EXISTS (SELECT 1 FROM activities WHERE business <> 'tostem')
     OR EXISTS (SELECT 1 FROM follow_ups WHERE business <> 'tostem')
     OR EXISTS (SELECT 1 FROM targets WHERE business <> 'tostem') THEN
    RAISE EXCEPTION 'Seaform records exist. Do not undo — ask first.';
  END IF;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads','activities','follow_ups','targets','stage_history',
    'lead_owner_history','lead_change_log','loss_reasons','lead_remarks','notifications',
    'rfqs','products','employees'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS business_scope ON %I', t);
    EXECUTE format('DROP TRIGGER IF EXISTS zz_business_stamp ON %I', t);
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS zzz_business_assignee ON follow_ups;
DROP TRIGGER IF EXISTS zz_business_supervisors ON employees;

DROP FUNCTION IF EXISTS stamp_business_lead();
DROP FUNCTION IF EXISTS stamp_business_child();
DROP FUNCTION IF EXISTS stamp_business_target();
DROP FUNCTION IF EXISTS check_business_assignee();
DROP FUNCTION IF EXISTS check_business_supervisors();
DROP FUNCTION IF EXISTS write_business();
DROP FUNCTION IF EXISTS visible_businesses();
DROP FUNCTION IF EXISTS current_employee_businesses();

ALTER TABLE targets DROP CONSTRAINT IF EXISTS targets_business_period_metric_unique;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads','activities','follow_ups','targets','stage_history',
    'lead_owner_history','lead_change_log','loss_reasons','lead_remarks','notifications',
    'rfqs','products'] LOOP
    EXECUTE format('ALTER TABLE %I DROP COLUMN IF EXISTS business', t);
  END LOOP;
END $$;

ALTER TABLE employees DROP COLUMN IF EXISTS businesses;

COMMIT;

NOTIFY pgrst, 'reload schema';
