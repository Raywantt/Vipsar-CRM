-- ============================================================
-- MIGRATION: the Estimation Executive can change an RFQ's number
-- (Fresh, R1, R2 …) — owner's ruling, 2026-12-25
--
-- WHAT IT DOES
--   * rfq_set_number(rfq, n): Estimation Executive or owner, any status.
--     n = 0 is Fresh, n = 3 is R3. The RFQ's kind follows the number, and so
--     does the RFQ Raised activity behind it, so the lead page, Team Report
--     and the Excel file agree. A price revision stays a price revision; only
--     its number changes.
--   * The next RFQ on a lead whose number was set by hand continues from the
--     highest number that stands (set R3 → next is R4). Other leads count as
--     before.
--   * Targets already counted stay counted (rfqs.counts_toward_target is only
--     written at approval, and this never changes the status).
--   * Each change is one row in rfq_events: who, when, "R1 → Fresh".
--
-- Run BEFORE the deploy (the app calls the function). Safe to re-run.
--
-- ⚠️ rfq_from_activity() is a full re-creation of
-- migration_rfq_replace_waiting.sql's. Re-running that file,
-- migration_rfq_fresh_after_send_back.sql, migration_lead_products.sql or
-- migration_rfq_desk.sql removes the "continues from R3" rule — re-run THIS
-- file straight after.
--
-- RUN: paste into the Supabase SQL Editor and Run.
-- ============================================================

BEGIN;

ALTER TABLE rfqs ADD COLUMN IF NOT EXISTS number_set_at TIMESTAMPTZ;

ALTER TABLE rfq_events DROP CONSTRAINT IF EXISTS rfq_events_action_check;
ALTER TABLE rfq_events ADD CONSTRAINT rfq_events_action_check
  CHECK (action IN ('raised','price_revision_started','approved','sent_back',
                    'raised_with_lixil','quoted','withdrawn','status_changed',
                    'renumbered'));

CREATE OR REPLACE FUNCTION rfq_set_number(p_rfq_id integer, p_number integer)
RETURNS rfqs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r      rfqs;
  v_kind text;
  v_old  text;
  v_new  text;
BEGIN
  IF COALESCE(current_employee_role(), '') NOT IN ('estimation_executive', 'owner') THEN
    RAISE EXCEPTION 'Only the Estimation Executive or the owner can change an RFQ number.' USING ERRCODE = '42501';
  END IF;
  IF p_number IS NULL OR p_number < 0 OR p_number > 99 THEN
    RAISE EXCEPTION 'Pick Fresh or a number from R1 to R99.' USING ERRCODE = '22023';
  END IF;

  r := rfq_lock_for_action(p_rfq_id);

  v_kind := CASE
    WHEN r.kind = 'price_revision' THEN 'price_revision'
    WHEN p_number = 0 THEN 'fresh'
    ELSE 'revised'
  END;
  IF v_kind = r.kind AND p_number = r.revision THEN
    RETURN r;
  END IF;

  v_old := CASE WHEN r.kind = 'fresh' OR r.revision = 0 THEN 'Fresh' ELSE 'R' || r.revision END;
  v_new := CASE WHEN p_number = 0 THEN 'Fresh' ELSE 'R' || p_number END;

  UPDATE rfqs
     SET kind = v_kind, revision = p_number, number_set_at = now(), updated_at = now()
   WHERE id = r.id
  RETURNING * INTO r;

  IF r.kind <> 'price_revision' AND r.activity_id IS NOT NULL THEN
    UPDATE activities SET rfq_kind = r.kind WHERE id = r.activity_id;
  END IF;

  INSERT INTO rfq_events (rfq_id, lead_id, is_test, action, from_status, to_status, actor_employee_id, note)
  VALUES (r.id, r.lead_id, r.is_test, 'renumbered', r.status, r.status, current_employee_id(),
          v_old || ' → ' || v_new);

  RETURN r;
END;
$$;

REVOKE ALL ON FUNCTION rfq_set_number(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION rfq_set_number(integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION rfq_from_activity()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_is_test  boolean;
  v_revision integer;
  v_by_hand  boolean;
  v_highest  integer;
BEGIN
  IF NEW.activity_type <> 'rfq_raised' OR NEW.lead_id IS NULL OR NOT rfq_desk_is_live() THEN
    RETURN NULL;
  END IF;

  v_is_test := COALESCE((SELECT e.is_test_account FROM employees e WHERE e.id = NEW.employee_id), false);

  -- Withdraw what is still waiting at the technical check. rfqs_after_write()
  -- records the 'withdrawn' event. The row lock means an approval pressed at
  -- the same moment either wins (the row is no longer with_technical, so it is
  -- left alone) or is told the RFQ is withdrawn.
  UPDATE rfqs
     SET status = 'withdrawn', withdrawn_at = now(),
         withdrawn_by = current_employee_id(), updated_at = now()
   WHERE lead_id = NEW.lead_id
     AND status = 'with_technical'
     AND is_test = v_is_test;

  -- How many RFQ Raised activities this lead had before this one AND still
  -- stood. Not counted: one the technical check sent back, and one replaced
  -- before it was checked (just above, or by an earlier replacement).
  -- Estimation's send-backs and hand withdrawals do count.
  SELECT count(*) INTO v_revision FROM activities a
   WHERE a.lead_id = NEW.lead_id AND a.activity_type = 'rfq_raised' AND a.id < NEW.id
     AND NOT EXISTS (
       SELECT 1 FROM rfqs s
        WHERE s.activity_id = a.id
          AND ((s.status = 'sent_back' AND s.sent_back_from = 'technical')
            OR (s.status = 'withdrawn' AND s.approved_at IS NULL
                AND (s.withdrawn_at = now()
                     OR EXISTS (SELECT 1 FROM rfqs n
                                 WHERE n.lead_id = s.lead_id AND n.id <> s.id
                                   AND n.raised_at = s.withdrawn_at)))));

  -- A number set by hand on this lead (rfq_set_number): carry on from the
  -- highest number that stands instead of the count.
  SELECT COALESCE(bool_or(s.number_set_at IS NOT NULL), false), max(s.revision)
    INTO v_by_hand, v_highest
    FROM rfqs s
   WHERE s.lead_id = NEW.lead_id
     AND s.is_test = v_is_test
     AND NOT (s.status = 'sent_back' AND s.sent_back_from IS NOT DISTINCT FROM 'technical')
     AND NOT (s.status = 'withdrawn' AND s.approved_at IS NULL
              AND (s.withdrawn_at = now()
                   OR EXISTS (SELECT 1 FROM rfqs n
                               WHERE n.lead_id = s.lead_id AND n.id <> s.id
                                 AND n.raised_at = s.withdrawn_at)));
  IF v_by_hand THEN
    v_revision := v_highest + 1;
  END IF;

  INSERT INTO rfqs (lead_id, activity_id, kind, revision,
                    raised_by_employee_id, logged_by_employee_id, is_test,
                    window_count, segments, product_ids)
  VALUES (
    NEW.lead_id,
    NEW.id,
    COALESCE(NEW.rfq_kind, 'fresh'),
    v_revision,
    NEW.employee_id,
    COALESCE(NEW.logged_by_employee_id, NEW.employee_id),
    v_is_test,
    NEW.rfq_window_count,
    COALESCE(NEW.rfq_segments, '{}'),
    -- The new form sends products; the old one sent segment keys.
    COALESCE(NULLIF(NEW.rfq_product_ids, '{}'), rfq_segment_product_ids(NEW.rfq_segments))
  );

  RETURN NULL;
END;
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';


-- ============================================================
-- CHECKS (read-only) — all three must be true
-- ============================================================
SELECT
  to_regprocedure('rfq_set_number(integer, integer)') IS NOT NULL      AS function_exists,
  pg_get_functiondef(oid) LIKE '%number_set_at%'                       AS numbering_continues,
  pg_get_functiondef(oid) LIKE '%status = ''with_technical''%'         AS replaces_waiting
FROM pg_proc WHERE proname = 'rfq_from_activity';
