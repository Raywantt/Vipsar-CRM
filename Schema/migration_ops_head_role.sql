-- ============================================================
-- migration_ops_head_role.sql  (2026-12-25)
--
-- Adds the role 'ops_head' ("Ops Head") and nothing else, like
-- migration_ops_coordinator_role.sql did for 'ops_coordinator'. The role is
-- created EMPTY on purpose (owner's word): it can be given to an employee, who
-- can log in and sees Today and Profile. No policy, table or function changes.
--
-- ORDER: re-creates employees_role_check with ALL TEN roles. Re-running
-- migration_ops_coordinator_role.sql, migration_post_sales.sql,
-- migration_rfq_desk_roles.sql, migration_bdm_role.sql,
-- migration_sales_manager.sql or migration_sales_coordinator.sql puts a
-- narrower list back - re-run this file straight after any of them.
--
-- RUN: paste into the Supabase SQL Editor and Run. Safe to re-run.
-- ============================================================

BEGIN;

ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_role_check;
ALTER TABLE employees ADD CONSTRAINT employees_role_check
  CHECK (role IN ('owner','sales_executive','sales_coordinator','sales_manager',
                  'business_development_manager',
                  'production_executive','estimation_executive',
                  'accountant',
                  'ops_coordinator',
                  'ops_head'));

COMMIT;

-- CHECK (expect true):
--   SELECT pg_get_constraintdef(oid) LIKE '%ops_head%' FROM pg_constraint WHERE conname = 'employees_role_check';
