-- ============================================================
-- MIGRATION: Seaform goes live (SEAFORM.md Phase 3, database part)
--
--   1. 'seaform' becomes a lead source (and only Seaform leads may use it;
--      Lixil stays Tostem's).
--   2. Seaform's two products: Kitchen, Wardrobes.
--   3. A Seaform lead follows its own funnel:
--      Calling > Site survey > Presentation > Design development >
--      Design review > Quote submission > Negotiation.
--      Tostem's stage rules are unchanged. Any Seaform lead still on the
--      first placeholder stages (enquiry, showroom_visit, measurement,
--      design, quote) is moved across, with its stage history.
--   4. No RFQ can be raised on a Seaform lead (the desk is Tostem's).
--   5. The two functions that skip row security now return this business only.
--   6. Nobody is alerted about a lead of a business they don't work in.
--
-- NEEDS: migration_business_lines.sql (Phase 1). Safe to run while the app is
-- live: it changes nothing for Tostem. Safe to re-run. When the stage names
-- below change, deploy the matching app straight after.
--
-- RE-RUN THIS FILE after any re-run of migration_business_lines.sql,
-- migration_rfq_desk_stage_gate.sql, migration_accompanied_activities.sql or
-- migration_manager_team_activity.sql, which would undo parts of it.
-- ============================================================

BEGIN;

-- ---- 1. the lead source ----
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass AS tbl, c.conname
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'c' AND cardinality(c.conkey) = 1
       AND ((c.conrelid = 'leads'::regclass AND a.attname = 'source_type')
         OR (c.conrelid = 'sites'::regclass AND a.attname = 'discovered_via'))
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

ALTER TABLE leads ADD CONSTRAINT leads_source_type_check CHECK (source_type IN
  ('scanning','lixil','referral_architect','referral_other','showroom_walkin','seaform'));
ALTER TABLE sites ADD CONSTRAINT sites_discovered_via_check CHECK (discovered_via IN
  ('scanning','lixil','referral_architect','referral_other','showroom_walkin','seaform'));
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_source_business_check;
ALTER TABLE leads ADD CONSTRAINT leads_source_business_check CHECK (
  NOT (source_type = 'lixil' AND business = 'seaform')
  AND NOT (source_type = 'seaform' AND business = 'tostem'));

-- ---- 2. products ----
INSERT INTO products (name, business, sort_order)
SELECT v.name, 'seaform', v.pos
  FROM (VALUES ('Kitchen', 101), ('Wardrobes', 102)) AS v(name, pos)
 WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.business = 'seaform' AND p.name = v.name);

-- ---- 3. stages ----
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

  -- Both funnels start at Calling; joinery follow-up is Tostem's alone.
  IF TG_OP = 'INSERT' AND NEW.business = 'seaform' AND NEW.current_stage = 'joinery_follow_up' THEN
    NEW.current_stage := 'calling';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION enforce_owner_only_stage_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- The 6 sequential funnel stages. Mirrors FUNNEL_SEQUENCE in
  -- src/lib/stageProgress.js — keep the two in step. (measurements and
  -- design_discussion retired 2026-09-08.)
  -- Each business has its own funnel (SEAFORM.md D8). Keep both lists in step
  -- with src/lib/leadStageOptions.js.
  seq         text[];
  first_stage text;
  gate_rank CONSTANT int := 4;   -- array_position(seq, 'rfq')
  caller_role text;
  from_stage  text;
  from_rank   int;
  to_rank     int;
  paused_at   text;
  gate_from   int;
BEGIN
  IF NEW.current_stage IS NOT DISTINCT FROM OLD.current_stage THEN
    RETURN NEW;
  END IF;

  IF NEW.business = 'seaform' THEN
    seq := ARRAY['calling','site_survey','presentation','design_development','design_review','quote_submission','negotiation'];
    IF NEW.current_stage <> ALL (seq || ARRAY['on_hold','won','lost']) THEN
      RAISE EXCEPTION 'That is not a Seaform stage.' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    seq := ARRAY['calling','presentation','joinery_follow_up','rfq','quote_submission','negotiation'];
  END IF;
  first_stage := seq[1];

  -- RFQ DESK (migration_rfq_desk.sql): an approved RFQ moving its lead to
  -- 'rfq'. rfqs_after_write() has already decided the move is forward.
  IF COALESCE(current_setting('app.rfq_desk_stage_change', true), 'off') = 'on'
     AND NEW.current_stage = 'rfq' THEN
    RETURN NEW;
  END IF;

  -- Admin SQL run in the Supabase SQL Editor has no auth.uid(), so
  -- current_employee_role() is NULL there — without this, bulk stage fixes
  -- run by hand would abort. A deactivated employee has a real auth.uid()
  -- but a NULL role, so they are still caught by the role test below.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  caller_role := COALESCE(current_employee_role(), '');

  IF caller_role NOT IN ('owner','sales_coordinator','sales_executive','sales_manager',
                         'business_development_manager') THEN
    RAISE EXCEPTION 'You do not have permission to change a lead''s stage'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Where an on-hold lead actually paused: the most recent non-on-hold
  -- history row, falling back to 'calling' for a lead never explicitly moved
  -- (its 'calling' is a column DEFAULT, not a logged change). Same derivation
  -- LeadDetail's stepper uses. Read once, for the gate and the forward rule.
  IF OLD.current_stage = 'on_hold' THEN
    SELECT sh.stage INTO paused_at
      FROM stage_history sh
     WHERE sh.lead_id = OLD.id
       AND sh.stage <> 'on_hold'
     ORDER BY sh.changed_at DESC
     LIMIT 1;
    paused_at := COALESCE(paused_at, first_stage);
  END IF;

  to_rank := array_position(seq, NEW.current_stage);

  -- RFQ DESK GATE (migration_rfq_desk_stage_gate.sql, 2026-10-31): while the
  -- desk is live, only the owner may move a lead from before RFQ Raised to
  -- RFQ Raised or past it. Everyone else's lead gets there by an approved RFQ
  -- (the exit above). A NULL current_stage reads as 'calling', as in the app.
  -- The RFQ desk is Tostem's; Seaform has no gate.
  IF NEW.business = 'tostem' AND caller_role <> 'owner' AND to_rank IS NOT NULL AND to_rank >= gate_rank
     AND rfq_desk_is_live() THEN
    gate_from := array_position(seq,
      CASE WHEN OLD.current_stage = 'on_hold' THEN paused_at
           ELSE COALESCE(OLD.current_stage, 'calling') END);
    IF gate_from IS NOT NULL AND gate_from < gate_rank THEN
      RAISE EXCEPTION
        'Log an RFQ Raised activity for this lead — it moves to RFQ Raised once the technical check approves the RFQ.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Owner and coordinator move a stage in any direction, including back.
  IF caller_role IN ('owner','sales_coordinator') THEN
    RETURN NEW;
  END IF;

  -- A BDM on their own still-unassigned pool lead: any direction.
  IF caller_role = 'business_development_manager'
     AND OLD.owner_employee_id IS NULL
     AND OLD.bdm_employee_id IS NOT DISTINCT FROM current_employee_id() THEN
    RETURN NEW;
  END IF;

  -- ---- sales_executive, sales_manager, and a BDM on a lead they own:
  -- ---- forward only, from here down

  -- Reopening a decided deal moves money back out of a reported figure.
  -- Treated as the largest reversal there is, whatever it reopens into.
  IF OLD.current_stage IN ('won','lost') THEN
    RAISE EXCEPTION
      'This deal is already marked %. Ask a coordinator or the owner to reopen it.',
      OLD.current_stage
      USING ERRCODE = 'check_violation';
  END IF;

  -- An on-hold lead is ranked at the stage it actually paused at, so a
  -- detour through On hold cannot launder a backward move (negotiation ->
  -- on_hold -> calling).
  IF OLD.current_stage = 'on_hold' THEN
    from_stage := paused_at;
  ELSE
    from_stage := OLD.current_stage;
  END IF;

  from_rank := array_position(seq, from_stage);

  -- An off-funnel destination (on_hold / won / lost) has no rank and is
  -- never "backward" — pausing or closing a deal is always allowed. An
  -- unrecognised legacy current_stage has no rank either — left alone
  -- rather than guessed at.
  IF from_rank IS NOT NULL AND to_rank IS NOT NULL AND to_rank < from_rank THEN
    RAISE EXCEPTION
      'You can only move a lead forward. Ask a coordinator or the owner to move it back.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

-- Leads and history written with the placeholder stages (after the function
-- above, which is what allows the new names). Seaform rows only.
UPDATE leads SET current_stage = CASE current_stage
         WHEN 'enquiry' THEN 'calling'
         WHEN 'showroom_visit' THEN 'presentation'
         WHEN 'measurement' THEN 'site_survey'
         WHEN 'design' THEN 'design_development'
         WHEN 'quote' THEN 'quote_submission' END
 WHERE business = 'seaform'
   AND current_stage IN ('enquiry','showroom_visit','measurement','design','quote');
UPDATE stage_history SET stage = CASE stage
         WHEN 'enquiry' THEN 'calling'
         WHEN 'showroom_visit' THEN 'presentation'
         WHEN 'measurement' THEN 'site_survey'
         WHEN 'design' THEN 'design_development'
         WHEN 'quote' THEN 'quote_submission' END
 WHERE business = 'seaform'
   AND stage IN ('enquiry','showroom_visit','measurement','design','quote');

-- ---- 4. no RFQ desk on Seaform ----
CREATE OR REPLACE FUNCTION refuse_seaform_rfq()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.business = 'seaform' AND NEW.activity_type = 'rfq_raised' THEN
    RAISE EXCEPTION 'RFQs are a Tostem activity. Seaform has no RFQ desk.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
-- zzz_: after zz_business_stamp, so the label is already on the row.
DROP TRIGGER IF EXISTS zzz_no_seaform_rfq ON activities;
CREATE TRIGGER zzz_no_seaform_rfq BEFORE INSERT OR UPDATE ON activities
  FOR EACH ROW EXECUTE FUNCTION refuse_seaform_rfq();

-- ---- 5. the two functions that skip row security ----
CREATE OR REPLACE FUNCTION accompanied_activities(
  p_from         timestamptz,
  p_to           timestamptz,
  p_companion_id integer DEFAULT NULL
)
RETURNS TABLE (
  id              integer,
  activity_type   text,
  created_at      timestamp,
  accompanied_by  integer,
  employee_id     integer,
  employee_name   text,
  lead_id         integer,
  party_id        integer,
  party_name      text,
  lead_party_name text,
  site_nickname   text,
  site_locality   text,
  site_house_no   text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.id,
         a.activity_type,
         a.created_at,
         a.accompanied_by,
         a.employee_id,
         e.name,
         a.lead_id,
         a.party_id,
         ap.name,
         lp.name,
         s.nickname,
         s.locality,
         s.house_no
    FROM activities a
    JOIN employees e       ON e.id = a.employee_id
    LEFT JOIN parties ap   ON ap.id = a.party_id
    LEFT JOIN leads l      ON l.id = a.lead_id
    LEFT JOIN parties lp   ON lp.id = l.party_id
    LEFT JOIN sites s      ON s.id = l.site_id
   WHERE a.business = ANY((SELECT visible_businesses())::text[])   -- this business only
     AND a.accompanied_by IS NOT NULL
     AND a.created_at >= (p_from AT TIME ZONE 'UTC')
     AND a.created_at <= (p_to AT TIME ZONE 'UTC')
     AND (p_companion_id IS NULL OR a.accompanied_by = p_companion_id)
     AND (
       a.accompanied_by = (SELECT current_employee_id())
       OR (SELECT current_employee_role()) = 'owner'
       OR a.accompanied_by = ANY((SELECT my_team_member_ids())::integer[])
       OR a.accompanied_by = ANY((SELECT my_managed_member_ids())::integer[])
     )
     AND (
       (SELECT viewer_sees_test_data())
       OR (a.employee_id <> ALL((SELECT test_employee_ids())::integer[])
           AND a.accompanied_by <> ALL((SELECT test_employee_ids())::integer[])
           AND COALESCE(a.lead_id <> ALL((SELECT test_lead_ids())::integer[]), true))
     )
   ORDER BY a.created_at, a.id;
$$;

CREATE OR REPLACE FUNCTION manager_activity_on_team_leads(p_lead_id integer DEFAULT NULL)
RETURNS TABLE (
  id                  integer,
  lead_id             integer,
  activity_type       text,
  rfq_kind            text,
  notes               text,
  created_at          timestamp,
  employee_id         integer,
  employee_name       text,
  accompanied_by      integer,
  accompanied_by_name text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.id,
         a.lead_id,
         a.activity_type::text,
         a.rfq_kind::text,
         a.notes::text,
         a.created_at,
         a.employee_id,
         m.name::text,
         a.accompanied_by,
         c.name::text
    FROM leads l
    JOIN employees o    ON o.id = l.owner_employee_id
    -- Logged by the lead OWNER'S manager — the one relationship this opens.
    JOIN activities a   ON a.lead_id = l.id AND a.employee_id = o.manager_id
    JOIN employees m    ON m.id = a.employee_id
    LEFT JOIN employees c ON c.id = a.accompanied_by
   -- A one-time filter: for every other role this is false before a single
   -- row is read, so the owner's and manager's calls cost nothing.
   WHERE a.business = ANY((SELECT visible_businesses())::text[])   -- this business only
     AND (SELECT current_employee_role()) IN ('sales_executive', 'sales_coordinator')
     AND (p_lead_id IS NULL OR l.id = p_lead_id)
     AND (
       l.owner_employee_id = (SELECT current_employee_id())
       OR ((SELECT current_employee_role()) = 'sales_coordinator'
           AND l.owner_employee_id = ANY((SELECT my_team_member_ids())::integer[]))
     )
     -- hide_test_accounts, repeated (see header).
     AND (
       (SELECT viewer_sees_test_data())
       OR (a.employee_id       <> ALL((SELECT test_employee_ids())::integer[])
           AND l.owner_employee_id <> ALL((SELECT test_employee_ids())::integer[])
           AND l.id            <> ALL((SELECT test_lead_ids())::integer[]))
     )
   ORDER BY a.created_at DESC, a.id DESC;
$$;

-- ---- 6. alerts only to people who work in that business ----
CREATE OR REPLACE FUNCTION skip_notification_outside_business()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.lead_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM leads l JOIN employees e ON e.id = NEW.employee_id
        WHERE l.id = NEW.lead_id AND NOT (l.business = ANY(e.businesses))) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zzz_business_recipient ON notifications;
CREATE TRIGGER zzz_business_recipient BEFORE INSERT ON notifications
  FOR EACH ROW EXECUTE FUNCTION skip_notification_outside_business();

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Check (read-only): two Seaform products, and the source list includes seaform.
SELECT name, business FROM products WHERE business = 'seaform' ORDER BY sort_order;
