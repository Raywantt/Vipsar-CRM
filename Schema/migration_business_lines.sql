-- ============================================================
-- MIGRATION: business lines, Phase 1 (SEAFORM.md) — Tostem + Seaform
--
-- WHAT IT DOES
--   * Labels every record that belongs to one business (`business` =
--     'tostem' | 'seaform'). Everything that exists today becomes 'tostem'.
--   * `employees.businesses` says which business(es) a person works in.
--     Everyone = {tostem}; the two owners and Raghav Dhingra = both.
--   * The database hands over only the business being looked at. The app says
--     which with one request header, `x-vip-business` (tostem|seaform|both).
--     NO HEADER = tostem, so today's app behaves exactly as before.
--   * One RESTRICTIVE policy per table (`business_scope`) — restrictive
--     policies are AND-ed on top of the existing ones, so they can only take
--     rows away. No existing policy, function or trigger is changed.
--   * Clients, architects, firms, sites, site contacts and areas stay shared.
--
-- WHAT IT DOES NOT DO (later phases, before any Seaform data exists)
--   * Scope the two SECURITY DEFINER readers that skip RLS
--     (accompanied_activities, manager_activity_on_team_leads).
--   * Seaform's stage rules, products, sources.
--   * Drop the old 4-column unique rule on targets (the running app's upsert
--     still names it).w
--
-- RUN: paste the whole file into the Supabase SQL Editor and press Run,
-- outside busy hours. It is one transaction: it all applies or none of it.
-- If it stops with "lock timeout", nothing changed — just run it again.
-- Safe to re-run. Then run verify_business_lines.sql.
-- UNDO: rollback_business_lines.sql
-- ============================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------------- 1. who works where ----------------
ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS businesses TEXT[] NOT NULL DEFAULT '{tostem}'
    CHECK (cardinality(businesses) >= 1 AND businesses <@ ARRAY['tostem','seaform']::text[]);

-- Three people work in both: two of the owners (by name — there is a third
-- owner, Khushbu Khanna, who stays Tostem only) and Raghav. Refuses to guess:
-- if a name doesn't match exactly one person, the whole migration stops.
DO $$
DECLARE
  n_owners integer;  n_bdm integer;
BEGIN
  SELECT count(*) INTO n_owners
    FROM employees
   WHERE lower(trim(name)) IN ('raywant', 'vipin beniwal')
     AND role = 'owner' AND is_active AND NOT is_test_account;
  SELECT count(*) INTO n_bdm
    FROM employees
   WHERE lower(trim(name)) = 'raghav dhingra'
     AND role = 'business_development_manager' AND is_active AND NOT is_test_account;
  IF n_owners <> 2 THEN
    RAISE EXCEPTION 'Expected the owners Raywant and Vipin Beniwal, matched %', n_owners;
  END IF;
  IF n_bdm <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one active BDM named Raghav Dhingra, found %', n_bdm;
  END IF;

  UPDATE employees SET businesses = '{tostem,seaform}'
   WHERE is_active AND NOT is_test_account
     AND ((role = 'owner' AND lower(trim(name)) IN ('raywant', 'vipin beniwal'))
          OR (role = 'business_development_manager' AND lower(trim(name)) = 'raghav dhingra'));
END $$;

-- ---------------- 2. the label ----------------
-- A constant default fills every existing row without rewriting the table.
ALTER TABLE leads              ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE activities         ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE follow_ups         ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE targets            ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE stage_history      ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE lead_owner_history ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE lead_change_log    ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE loss_reasons       ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE lead_remarks       ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE notifications      ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE rfqs               ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));
ALTER TABLE products           ADD COLUMN IF NOT EXISTS business TEXT NOT NULL DEFAULT 'tostem' CHECK (business IN ('tostem','seaform'));

-- One person can hold the same target in both businesses. The old 4-column
-- rule stays until the app stops naming it.
ALTER TABLE targets DROP CONSTRAINT IF EXISTS targets_business_period_metric_unique;
ALTER TABLE targets ADD CONSTRAINT targets_business_period_metric_unique
  UNIQUE (business, employee_id, period_type, period_value, metric_name);

-- ---------------- 3. helpers ----------------
-- SECURITY DEFINER because they read `employees`, whose own policy (below)
-- uses them. Policies call them as (SELECT fn()), so once per statement.

CREATE OR REPLACE FUNCTION current_employee_businesses()
RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT businesses FROM employees WHERE auth_user_id = auth.uid() AND is_active),
    '{}'::text[]);
$$;

-- What this request may read. The header only ever NARROWS what the person
-- belongs to: asking for a business they aren't in gives their own instead
-- (which is also what lets a Seaform-only person open a build that sends no
-- header). 'both' gives everything they belong to.
CREATE OR REPLACE FUNCTION visible_businesses()
RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (SELECT current_employee_businesses() AS mine),
  req AS (
    SELECT COALESCE(
      NULLIF(NULLIF(current_setting('request.headers', true), '')::json ->> 'x-vip-business', ''),
      'tostem') AS asked
  )
  SELECT CASE
           WHEN asked = 'both' THEN mine
           WHEN asked = ANY(mine) THEN ARRAY[asked]
           ELSE mine
         END
    FROM me, req;
$$;

-- The business a NEW record goes into. NULL on 'Both': the app must name one.
CREATE OR REPLACE FUNCTION write_business()
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN cardinality(v) = 1 THEN v[1] END FROM visible_businesses() AS v;
$$;

GRANT EXECUTE ON FUNCTION current_employee_businesses(), visible_businesses(), write_business()
  TO authenticated;

-- ---------------- 4. stamping (the app never has to send the label) ----------------
-- Trigger names start with zz_ so they run after every other BEFORE trigger.
-- `auth.uid() IS NULL` = SQL Editor / service_role: what they pass is kept.

CREATE OR REPLACE FUNCTION stamp_business_lead()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      NEW.business := write_business();
      IF NEW.business IS NULL THEN
        RAISE EXCEPTION 'Choose Tostem or Seaform before creating a lead.';
      END IF;
    ELSIF NEW.business IS DISTINCT FROM OLD.business THEN
      RAISE EXCEPTION 'A lead cannot be moved between Tostem and Seaform.';
    END IF;
  END IF;

  IF NEW.owner_employee_id IS NOT NULL
     AND (TG_OP = 'INSERT'
          OR NEW.owner_employee_id IS DISTINCT FROM OLD.owner_employee_id
          OR NEW.business IS DISTINCT FROM OLD.business)
     AND NOT EXISTS (SELECT 1 FROM employees
                      WHERE id = NEW.owner_employee_id AND NEW.business = ANY(businesses))
  THEN
    RAISE EXCEPTION 'That person does not work in %, so they cannot own this lead.', initcap(NEW.business);
  END IF;
  RETURN NEW;
END $$;

-- Every table that has a lead_id: the label is the LEAD's. Without a lead (an
-- Office Day, an architect meeting, a general reminder) it is the business on screen.
CREATE OR REPLACE FUNCTION stamp_business_child()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Same lead, or unlinked from one (a deleted lead): the label stays.
    IF NEW.lead_id IS NULL OR NEW.lead_id IS NOT DISTINCT FROM OLD.lead_id THEN
      IF auth.uid() IS NOT NULL THEN NEW.business := OLD.business; END IF;
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.lead_id IS NOT NULL THEN
    SELECT business INTO v_business FROM leads WHERE id = NEW.lead_id;
  ELSIF auth.uid() IS NOT NULL THEN
    v_business := write_business();
    IF v_business IS NULL THEN
      RAISE EXCEPTION 'Choose Tostem or Seaform before saving this.';
    END IF;
  END IF;
  NEW.business := COALESCE(v_business, NEW.business);

  IF auth.uid() IS NOT NULL AND NOT (NEW.business = ANY(current_employee_businesses())) THEN
    RAISE EXCEPTION 'You do not work in %.', initcap(NEW.business);
  END IF;
  RETURN NEW;
END $$;

-- Targets have no lead.
CREATE OR REPLACE FUNCTION stamp_business_target()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      NEW.business := write_business();
      IF NEW.business IS NULL THEN
        RAISE EXCEPTION 'Choose Tostem or Seaform before setting a target.';
      END IF;
    ELSE
      NEW.business := OLD.business;
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM employees WHERE id = NEW.employee_id AND NEW.business = ANY(businesses)) THEN
    RAISE EXCEPTION 'That person does not work in %.', initcap(NEW.business);
  END IF;
  RETURN NEW;
END $$;

-- A reminder can't be handed to someone who would never see it.
CREATE OR REPLACE FUNCTION check_business_assignee()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN RETURN NEW; END IF;
  END IF;
  IF NEW.assigned_to IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM employees WHERE id = NEW.assigned_to AND NEW.business = ANY(businesses)) THEN
    RAISE EXCEPTION 'That person does not work in %, so this reminder cannot be assigned to them.', initcap(NEW.business);
  END IF;
  RETURN NEW;
END $$;

-- A coordinator or manager must work wherever their executive does.
CREATE OR REPLACE FUNCTION check_business_supervisors()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM employees s
              WHERE s.id IN (NEW.coordinator_id, NEW.manager_id)
                AND NOT (NEW.businesses <@ s.businesses)) THEN
    RAISE EXCEPTION 'A coordinator or manager must work in the same business as the executive.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS zz_business_stamp ON leads;
CREATE TRIGGER zz_business_stamp BEFORE INSERT OR UPDATE ON leads
  FOR EACH ROW EXECUTE FUNCTION stamp_business_lead();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['activities','follow_ups','stage_history','lead_owner_history',
    'lead_change_log','loss_reasons','lead_remarks','notifications','rfqs'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS zz_business_stamp ON %I', t);
    EXECUTE format('CREATE TRIGGER zz_business_stamp BEFORE INSERT OR UPDATE ON %I
                    FOR EACH ROW EXECUTE FUNCTION stamp_business_child()', t);
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS zz_business_stamp ON targets;
CREATE TRIGGER zz_business_stamp BEFORE INSERT OR UPDATE ON targets
  FOR EACH ROW EXECUTE FUNCTION stamp_business_target();

-- zzz_: after zz_business_stamp, so the label is already on the row.
DROP TRIGGER IF EXISTS zzz_business_assignee ON follow_ups;
CREATE TRIGGER zzz_business_assignee BEFORE INSERT OR UPDATE ON follow_ups
  FOR EACH ROW EXECUTE FUNCTION check_business_assignee();

DROP TRIGGER IF EXISTS zz_business_supervisors ON employees;
CREATE TRIGGER zz_business_supervisors
  BEFORE INSERT OR UPDATE OF businesses, coordinator_id, manager_id ON employees
  FOR EACH ROW EXECUTE FUNCTION check_business_supervisors();

-- ---------------- 5. only the business on screen ----------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads','activities','follow_ups','targets','stage_history',
    'lead_owner_history','lead_change_log','loss_reasons','lead_remarks','notifications',
    'rfqs','products'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS business_scope ON %I', t);
    EXECUTE format('CREATE POLICY business_scope ON %I AS RESTRICTIVE FOR SELECT TO authenticated
                    USING (business = ANY((SELECT visible_businesses())::text[]))', t);
  END LOOP;
END $$;

-- People: a Seaform-only person doesn't appear in Tostem lists, and the reverse.
DROP POLICY IF EXISTS business_scope ON employees;
CREATE POLICY business_scope ON employees AS RESTRICTIVE FOR SELECT TO authenticated
  USING (businesses && (SELECT visible_businesses())::text[]);

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Shown after the run: the three people who work in both.
SELECT name, role, businesses FROM employees WHERE cardinality(businesses) > 1 ORDER BY name;
