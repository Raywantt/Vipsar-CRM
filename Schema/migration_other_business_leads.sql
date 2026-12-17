-- ============================================================
-- "Also with Seaform / Tostem" — SEAFORM.md D5 (Phase 4, first piece)
--
-- other_business_leads(p_lead_id) answers one question for the lead page:
-- is the SAME CLIENT also a lead in the OTHER business? It returns, for each
-- such lead, only its business, its stage, its owner's NAME and when it began.
-- No value, notes, client or id comes back, so the other lead can be shown
-- as a tag but never opened.
--
-- WHAT COUNTS AS "THE SAME CLIENT" (owner's choice, 2026-12-17): the lead's
-- main party (leads.party_id) — by that record, OR any other party record
-- carrying the same mobile number (last 10 digits, so +91 / spaces / a leading
-- 0 don't matter) — OR the same site. Only the MAIN party is matched, never
-- the architect or referrer: one architect sits on dozens of leads in both
-- businesses and would tag every one of them.
--
-- WHO MAY ASK: any active employee (the app only asks for a lead it has
-- opened). It is SECURITY DEFINER because the business_scope policy hides the
-- other business's rows from the caller by design; what it hands back is the
-- D5 tag and nothing more. A caller who guesses a lead id learns that a
-- same-client lead exists in the other business, with its stage and owner —
-- no client, value or note. Accepted.
--
-- Test accounts are hidden exactly as hide_test_accounts hides them (a DEFINER
-- function skips RLS, so the rule is repeated with the same helpers).
--
-- Needs no other migration beyond the ones already live. Fails soft: until it
-- runs, the app simply shows no tag. Safe to re-run.
-- ============================================================

BEGIN;

DROP FUNCTION IF EXISTS other_business_leads(integer);

CREATE FUNCTION other_business_leads(p_lead_id integer)
RETURNS TABLE (
  business   text,
  stage      text,
  owner_name text,
  created_at timestamp
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (
    SELECT l.business, l.party_id, l.site_id,
           NULLIF(right(regexp_replace(COALESCE(p.mobile, ''), '\D', '', 'g'), 10), '') AS tail
      FROM leads l
      LEFT JOIN parties p ON p.id = l.party_id
     WHERE l.id = p_lead_id
  ),
  same_client AS (
    SELECT p.id
      FROM parties p, me
     WHERE p.id = me.party_id
        OR (length(me.tail) = 10
            AND right(regexp_replace(COALESCE(p.mobile, ''), '\D', '', 'g'), 10) = me.tail)
  )
  SELECT l.business, l.current_stage, e.name, l.created_at
    FROM leads l
    CROSS JOIN me
    LEFT JOIN employees e ON e.id = l.owner_employee_id
   WHERE (SELECT current_employee_id()) IS NOT NULL
     AND l.business <> me.business
     AND (l.party_id IN (SELECT id FROM same_client)
          OR (me.site_id IS NOT NULL AND l.site_id = me.site_id))
     AND ((SELECT viewer_sees_test_data())
          OR COALESCE(l.id <> ALL((SELECT test_lead_ids())::integer[]), true))
   ORDER BY l.created_at DESC, l.id DESC
   LIMIT 5;
$$;

REVOKE ALL ON FUNCTION other_business_leads(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION other_business_leads(integer) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
