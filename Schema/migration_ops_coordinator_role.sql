-- ============================================================
-- migration_ops_coordinator_role.sql  (2026-12-25)
--
-- Adds the role 'ops_coordinator' ("Ops Coordinator") and nothing else.
-- The role is created EMPTY on purpose (owner's word): it can be given to an
-- employee, who can log in and sees Today and Profile. No policy, table or
-- function changes, so the role reads and writes nothing.
--
-- validate_employee_role_assignment() needs no change: it already refuses a
-- coordinator_id or manager_id on any role but exec/manager, so this role can
-- neither report to anyone nor be reported to.
--
-- ORDER: re-creates employees_role_check, like migration_post_sales.sql did.
-- Re-running migration_post_sales.sql, migration_rfq_desk_roles.sql,
-- migration_bdm_role.sql, migration_sales_manager.sql or
-- migration_sales_coordinator.sql puts the narrower list back (and fails once
-- an ops coordinator exists) - re-run this file straight after any of them.
--
-- RUN: paste into the Supabase SQL Editor and Run. Safe to re-run.
-- Run it BEFORE the app deploy is used to assign the role. The deploy itself
-- is safe either way: until this has run, saving the role is refused with
-- "violates check constraint employees_role_check" and nothing else breaks.
-- ============================================================

BEGIN;

ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_role_check;
ALTER TABLE employees ADD CONSTRAINT employees_role_check
  CHECK (role IN ('owner','sales_executive','sales_coordinator','sales_manager',
                  'business_development_manager',
                  'production_executive','estimation_executive',
                  'accountant',
                  'ops_coordinator'));

COMMIT;

-- CHECK (expect true):
--   SELECT pg_get_constraintdef(oid) LIKE '%ops_coordinator%' FROM pg_constraint WHERE conname = 'employees_role_check';
