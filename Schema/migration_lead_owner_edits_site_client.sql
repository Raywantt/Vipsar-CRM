-- ============================================================
-- MIGRATION: the lead's CURRENT owner may edit that lead's site and client
-- (2026-12-05)
--
-- WHY. `sites` and `parties` UPDATE were "own data or owner role": only the
-- person recorded as having found the site (`sites.discovered_by`) or created
-- the party (`parties.created_by`) could edit it — plus the owner, and a
-- coordinator for their team. Being the lead's current owner did not count.
-- So on a lead that was REASSIGNED (or came in through an import), the new
-- owner was shown Lead Detail's Site details and Client details forms, but
-- every save matched 0 rows and the app said "Not found or not yours."
-- Seen 2026-12-05: a sales manager could not add a pincode to her own lead.
--
-- WHAT. Two new, additive PERMISSIVE policies. Nothing existing is changed,
-- so owner / coordinator / creator behaviour is exactly as before:
--
--   sites.lead_owner_update    a site linked to a lead I own (leads.site_id)
--   parties.lead_owner_update  a CLIENT party that is the main party
--                              (leads.party_id) of a lead I own
--
-- Parties are limited to party_type = 'client' on purpose: Client details is
-- the only form that edits a party by itself, and it only edits a client. An
-- architect or firm can be the main party of one lead while appearing on
-- dozens of others; letting any of those leads' owners rename them is not
-- what was asked for, so they keep their creator-or-owner rule.
--
-- The `leads` read inside each EXISTS runs under the viewer's own RLS, so it
-- can only ever see leads the viewer can already see; `owner_employee_id =
-- me` narrows it to their own. Postgres applies UPDATE policies only to the
-- rows a statement targets (here always one row, by id), so this costs one
-- indexed lookup per save — not a per-row scan of either table.
--
-- No column, table, trigger or function changes, and no app change: the app
-- already shows these forms to the lead's owner. Safe to re-run. Independent
-- of the migration order in CLAUDE.md — the policy names are new, and no
-- other file defines them.
--
-- RUN: paste into the Supabase SQL Editor and press Run. The CHECKS block at
-- the bottom lists the two new policies. Then run
-- Schema/verify_lead_owner_edits_site_client.sql to prove it as real sessions.
-- ============================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- sites: the owner of a lead linked to this site
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "lead_owner_update" ON public.sites;
CREATE POLICY "lead_owner_update" ON public.sites
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leads l
       WHERE l.site_id = sites.id
         AND l.owner_employee_id = (SELECT current_employee_id())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.leads l
       WHERE l.site_id = sites.id
         AND l.owner_employee_id = (SELECT current_employee_id())
    )
  );

-- ---------------------------------------------------------------------------
-- parties: a client who is the main party of a lead I own
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "lead_owner_update" ON public.parties;
CREATE POLICY "lead_owner_update" ON public.parties
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    party_type = 'client'
    AND EXISTS (
      SELECT 1 FROM public.leads l
       WHERE l.party_id = parties.id
         AND l.owner_employee_id = (SELECT current_employee_id())
    )
  )
  WITH CHECK (
    party_type = 'client'
    AND EXISTS (
      SELECT 1 FROM public.leads l
       WHERE l.party_id = parties.id
         AND l.owner_employee_id = (SELECT current_employee_id())
    )
  );

-- The two lookups use idx_leads_site / idx_leads_party (tostem_crm_schema.sql).

COMMIT;

-- ---------------------------------------------------------------------------
-- CHECKS (read-only): expect two rows, one per table, cmd = UPDATE.
-- ---------------------------------------------------------------------------
SELECT tablename, policyname, cmd, permissive, roles
  FROM pg_policies
 WHERE schemaname = 'public'
   AND policyname = 'lead_owner_update'
 ORDER BY tablename;

-- ---------------------------------------------------------------------------
-- UNDO (only if needed):
--   DROP POLICY IF EXISTS "lead_owner_update" ON public.sites;
--   DROP POLICY IF EXISTS "lead_owner_update" ON public.parties;
-- ---------------------------------------------------------------------------
