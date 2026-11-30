-- ============================================================
-- MIGRATION: a new RFQ replaces the one still waiting at the technical check
-- (owner's ruling, 2026-11-30)
--
-- WHY: nothing stopped a second RFQ Raised being logged on a lead while the
-- first still waited for the Production Executive. Both sat in the queue and
-- the second read "R1" — six times since launch.
--
-- THE RULE: logging an RFQ Raised on a lead withdraws any RFQ on that lead
-- still 'with_technical'. A replaced RFQ never passed the check, so — like one
-- the technical check sent back — it is not counted into rfqs.revision, and
-- the app classes the replacement as if it had never been raised.
-- RFQs already past the technical check are untouched.
--
-- HOW A REPLACED RFQ IS RECOGNISED (no new column): withdrawn, never approved,
-- and its withdrawn_at equals another RFQ's raised_at on the same lead — both
-- are now() of the one transaction. src/lib/rfqKind.js (isReplacedRfq) reads
-- the same three facts; keep the two in step.
--
-- Function body only: no table, column, policy or grant changes. Run it BEFORE
-- the deploy (the new app words the form as "replaces it"). Safe to re-run.
--
-- ⚠️ A full re-creation of migration_rfq_fresh_after_send_back.sql's
-- rfq_from_activity() (itself over migration_lead_products.sql's). Re-running
-- either of those, or migration_rfq_desk.sql, removes this rule — re-run THIS
-- file straight after.
--
-- RUN: paste into the Supabase SQL Editor and Run.
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION rfq_from_activity()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_is_test boolean;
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

  INSERT INTO rfqs (lead_id, activity_id, kind, revision,
                    raised_by_employee_id, logged_by_employee_id, is_test,
                    window_count, segments, product_ids)
  VALUES (
    NEW.lead_id,
    NEW.id,
    COALESCE(NEW.rfq_kind, 'fresh'),
    -- How many RFQ Raised activities this lead had before this one AND still
    -- stood. Not counted: one the technical check sent back, and one replaced
    -- before it was checked (just above, or by an earlier replacement).
    -- Estimation's send-backs and hand withdrawals do count.
    (SELECT count(*) FROM activities a
      WHERE a.lead_id = NEW.lead_id AND a.activity_type = 'rfq_raised' AND a.id < NEW.id
        AND NOT EXISTS (
          SELECT 1 FROM rfqs s
           WHERE s.activity_id = a.id
             AND ((s.status = 'sent_back' AND s.sent_back_from = 'technical')
               OR (s.status = 'withdrawn' AND s.approved_at IS NULL
                   AND (s.withdrawn_at = now()
                        OR EXISTS (SELECT 1 FROM rfqs n
                                    WHERE n.lead_id = s.lead_id AND n.id <> s.id
                                      AND n.raised_at = s.withdrawn_at)))))),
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


-- ============================================================
-- CHECKS (read-only) — both must be true
-- ============================================================
SELECT
  pg_get_functiondef(oid) LIKE '%status = ''with_technical''%' AS replaces_waiting,
  pg_get_functiondef(oid) LIKE '%product_ids%'                 AS products_kept
FROM pg_proc WHERE proname = 'rfq_from_activity';
