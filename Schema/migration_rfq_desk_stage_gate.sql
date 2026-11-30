-- ============================================================
-- MIGRATION: the RFQ desk stage gate (owner's ruling, 2026-10-31)
--
-- While the RFQ desk is live, a lead still BEFORE RFQ Raised (Calling /
-- Presentation / Joinery follow-up) may reach RFQ Raised — or jump past it to
-- Quote submission / Negotiation — only through an approved RFQ. Nobody but
-- the owner may make that move by hand.
--
-- Why: the stage chip let anyone tap "RFQ Raised" without logging an RFQ
-- Raised activity, so nothing ever reached the Production Executive. Between
-- the desk's launch (6 Oct) and 31 Oct, 12 leads were moved to RFQ Raised that
-- way with no desk RFQ at all (3 of them since moved on to Quote submission or
-- Negotiation) — the "I raised it and it never reached the technical check"
-- complaints.
--
-- Still allowed, for everyone who could before:
--   * the approval's own move (rfqs_after_write() sets app.rfq_desk_stage_change)
--   * pausing or closing a lead (on_hold / won / lost) from any stage
--   * any move on a lead already at RFQ Raised or later
--   * admin SQL in the SQL Editor (no auth.uid())
--   * everything, for the owner
--   * everything, while the desk is switched off (rfq_desk_settings)
-- An on-hold lead is gated by the stage it paused at (its latest non-on-hold
-- stage_history row, else 'calling'). An unrecognised legacy stage is left
-- alone. The app's copy of the rule is src/lib/stageProgress.js
-- (isPastRfqGateMove) + roles.js (canSkipRfqDesk) — keep the two in step.
--
-- A full re-creation of migration_rfq_desk.sql's enforce_owner_only_stage_change()
-- (its RFQ desk exit, role list, BDM pool rule, won/lost reopen rule, on-hold
-- ranking and forward-only rule are all kept, word for word in effect). Function
-- body only — no table, column, policy or grant changes, so it can run before or
-- after the deploy. Safe to re-run.
--
-- ⚠️ Re-running migration_rfq_desk.sql, migration_bdm_role.sql,
-- migration_bdm_handoff.sql, migration_retire_measurements_design_discussion.sql
-- or migration_lead_remarks_and_lixil_notify.sql puts an older body back —
-- re-run THIS file straight after (and migration_rfq_desk.sql before it, per
-- CLAUDE.md's order).
--
-- RUN: paste into the Supabase SQL Editor and Run.
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION enforce_owner_only_stage_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- The 6 sequential funnel stages. Mirrors FUNNEL_SEQUENCE in
  -- src/lib/stageProgress.js — keep the two in step. (measurements and
  -- design_discussion retired 2026-09-08.)
  seq CONSTANT text[] := ARRAY[
    'calling','presentation','joinery_follow_up',
    'rfq','quote_submission','negotiation'
  ];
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
    paused_at := COALESCE(paused_at, 'calling');
  END IF;

  to_rank := array_position(seq, NEW.current_stage);

  -- RFQ DESK GATE (migration_rfq_desk_stage_gate.sql, 2026-10-31): while the
  -- desk is live, only the owner may move a lead from before RFQ Raised to
  -- RFQ Raised or past it. Everyone else's lead gets there by an approved RFQ
  -- (the exit above). A NULL current_stage reads as 'calling', as in the app.
  IF caller_role <> 'owner' AND to_rank IS NOT NULL AND to_rank >= gate_rank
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

-- The trigger itself is unchanged (BEFORE UPDATE ON leads, from
-- migration_rfq_desk.sql); re-created so this file stands alone.
DROP TRIGGER IF EXISTS owner_only_stage_change ON leads;
CREATE TRIGGER owner_only_stage_change
  BEFORE UPDATE ON leads
  FOR EACH ROW
  EXECUTE FUNCTION enforce_owner_only_stage_change();

COMMIT;


-- ============================================================
-- CHECKS (read-only) — run after
-- ============================================================
-- The gate is live (must be true):
--   SELECT prosrc LIKE '%RFQ DESK GATE%' FROM pg_proc WHERE proname = 'enforce_owner_only_stage_change';
-- The approval's exit survived (must be true):
--   SELECT prosrc LIKE '%rfq_desk_stage_change%' FROM pg_proc WHERE proname = 'enforce_owner_only_stage_change';
-- Exactly one stage trigger on leads (must be 1):
--   SELECT count(*) FROM pg_trigger WHERE tgrelid = 'leads'::regclass AND tgname = 'owner_only_stage_change';
--
-- Behaviour must be checked as a real signed-in session (the SQL Editor has no
-- auth.uid(), so the gate never applies there): as a test exec, tapping RFQ
-- Raised on a Calling lead must fail with the message above; as the owner it
-- must still work.
