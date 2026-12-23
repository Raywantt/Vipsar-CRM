-- A business development manager may add remarks on any lead they brought in,
-- including after the owner has assigned it to a sales executive (owner,
-- 2026-12-23). Before this they could only while it waited in the pool
-- ("bdm_pool_insert", migration_bdm_role.sql). A lead they work themselves is
-- already covered by "insert_if_can_edit_lead".
--
-- A new policy name on purpose: policies are OR'd, so a re-run of
-- migration_bdm_role.sql only re-adds the narrower one and takes nothing away.
-- Remarks stay append-only. Safe to re-run.

DROP POLICY IF EXISTS "bdm_pool_insert" ON lead_remarks;
DROP POLICY IF EXISTS "bdm_tagged_insert" ON lead_remarks;
CREATE POLICY "bdm_tagged_insert" ON lead_remarks
  FOR INSERT WITH CHECK (
    (SELECT current_employee_role()) = 'business_development_manager'
    AND employee_id = (SELECT current_employee_id())
    AND EXISTS (
      SELECT 1 FROM leads l
       WHERE l.id = lead_remarks.lead_id
         AND l.bdm_employee_id = (SELECT current_employee_id())
    )
  );

-- Check: expect bdm_tagged_insert and insert_if_can_edit_lead (INSERT),
-- readable_if_lead_visible (SELECT), plus the restrictive business / test ones.
SELECT policyname, cmd FROM pg_policies WHERE tablename = 'lead_remarks' ORDER BY policyname;
