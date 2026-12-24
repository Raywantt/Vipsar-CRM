-- ============================================================
-- migration_docket_queue_salesperson.sql   (2026-12-24)
--
-- The Production Executive's "Docket required" list now also names the deal's
-- SALESPERSON (owner_name). Only docket_queue() changes: one more column, the
-- same rows, still no phone, no lead and no money. The same function body is in
-- migration_production_docket.sql, so a re-run of that file keeps it.
-- Safe to run twice; the app works with or without it (the line just stays
-- hidden until this has run).
-- ============================================================

BEGIN;

DROP FUNCTION IF EXISTS docket_queue();
CREATE FUNCTION docket_queue()
RETURNS TABLE (
  order_id         integer,
  lead_id          integer,
  party_name       text,
  site_nickname    text,
  site_locality    text,
  site_house_no    text,
  site_area        text,
  office_territory text,
  owner_name       text,
  measured_on      date,
  windows          integer,
  frost_glass      boolean,
  exhaust_cut      boolean,
  remarks          text,
  measured_by      text,
  measured_in_at   timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.lead_id, p.name, s.nickname, s.locality, s.house_no, a.area_name,
         l.office_territory, ow.name,
         m.measured_on, m.windows, m.frost_glass, m.exhaust_cut, m.remarks, se.name, m.recorded_at
    FROM orders o
    JOIN order_measurements m ON m.order_id = o.id
    JOIN leads l              ON l.id = o.lead_id
    LEFT JOIN parties p       ON p.id = l.party_id
    LEFT JOIN employees ow    ON ow.id = l.owner_employee_id
    LEFT JOIN sites s         ON s.id = l.site_id
    LEFT JOIN areas a         ON a.id = s.area_id
    LEFT JOIN site_engineers se ON se.id = m.site_engineer_id
   WHERE o.business = 'tostem'
     AND current_employee_role() IN ('production_executive', 'owner')
     AND order_test_scope_ok(o.is_test)
     AND NOT EXISTS (SELECT 1 FROM order_dockets d WHERE d.order_id = o.id)
   ORDER BY m.recorded_at, o.id;
$$;

REVOKE EXECUTE ON FUNCTION docket_queue() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION docket_queue() TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
