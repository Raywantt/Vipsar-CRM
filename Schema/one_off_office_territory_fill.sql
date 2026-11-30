-- One-off: fill office_territory on 136 active leads that had none.
-- Source: Active_leads_missing_office_by_owner.xlsx (filled in by the owner, 7 Oct 2026).
-- 132 Ludhiana, 4 Patiala (leads 366, 387, 392, 393).
-- Only touches a lead whose office is STILL blank and which is still active,
-- so it can't overwrite anything filled in since the sheet was made.
-- Expected result: in_sheet 136, updated 136, ludhiana 132, patiala 4.
-- Run in the Supabase SQL Editor. Safe to re-run: a second run updates 0.

WITH src(id, office) AS (VALUES (197,'Ludhiana'),(200,'Ludhiana'),(201,'Ludhiana'),(210,'Ludhiana'),(211,'Ludhiana'),(215,'Ludhiana'),(216,'Ludhiana'),(217,'Ludhiana'),(218,'Ludhiana'),(220,'Ludhiana'),(221,'Ludhiana'),(222,'Ludhiana'),(225,'Ludhiana'),(226,'Ludhiana'),(230,'Ludhiana'),(231,'Ludhiana'),(233,'Ludhiana'),(234,'Ludhiana'),(235,'Ludhiana'),(241,'Ludhiana'),(242,'Ludhiana'),(252,'Ludhiana'),(253,'Ludhiana'),(254,'Ludhiana'),(255,'Ludhiana'),(256,'Ludhiana'),(257,'Ludhiana'),(259,'Ludhiana'),(260,'Ludhiana'),(261,'Ludhiana'),(262,'Ludhiana'),(264,'Ludhiana'),(265,'Ludhiana'),(267,'Ludhiana'),(268,'Ludhiana'),(269,'Ludhiana'),(270,'Ludhiana'),(271,'Ludhiana'),(272,'Ludhiana'),(275,'Ludhiana'),(276,'Ludhiana'),(278,'Ludhiana'),(279,'Ludhiana'),(280,'Ludhiana'),(283,'Ludhiana'),(288,'Ludhiana'),(289,'Ludhiana'),(291,'Ludhiana'),(293,'Ludhiana'),(295,'Ludhiana'),(297,'Ludhiana'),(298,'Ludhiana'),(300,'Ludhiana'),(301,'Ludhiana'),(302,'Ludhiana'),(306,'Ludhiana'),(307,'Ludhiana'),(308,'Ludhiana'),(311,'Ludhiana'),(312,'Ludhiana'),(315,'Ludhiana'),(318,'Ludhiana'),(319,'Ludhiana'),(320,'Ludhiana'),(322,'Ludhiana'),(323,'Ludhiana'),(324,'Ludhiana'),(325,'Ludhiana'),(328,'Ludhiana'),(332,'Ludhiana'),(333,'Ludhiana'),(334,'Ludhiana'),(336,'Ludhiana'),(338,'Ludhiana'),(345,'Ludhiana'),(346,'Ludhiana'),(348,'Ludhiana'),(349,'Ludhiana'),(350,'Ludhiana'),(351,'Ludhiana'),(352,'Ludhiana'),(402,'Ludhiana'),(356,'Ludhiana'),(358,'Ludhiana'),(359,'Ludhiana'),(363,'Ludhiana'),(369,'Ludhiana'),(366,'Patiala'),(370,'Ludhiana'),(375,'Ludhiana'),(376,'Ludhiana'),(380,'Ludhiana'),(381,'Ludhiana'),(387,'Patiala'),(388,'Ludhiana'),(389,'Ludhiana'),(377,'Ludhiana'),(391,'Ludhiana'),(392,'Patiala'),(393,'Patiala'),(395,'Ludhiana'),(396,'Ludhiana'),(400,'Ludhiana'),(401,'Ludhiana'),(404,'Ludhiana'),(409,'Ludhiana'),(411,'Ludhiana'),(412,'Ludhiana'),(414,'Ludhiana'),(415,'Ludhiana'),(416,'Ludhiana'),(419,'Ludhiana'),(420,'Ludhiana'),(423,'Ludhiana'),(424,'Ludhiana'),(426,'Ludhiana'),(427,'Ludhiana'),(428,'Ludhiana'),(429,'Ludhiana'),(430,'Ludhiana'),(432,'Ludhiana'),(433,'Ludhiana'),(434,'Ludhiana'),(435,'Ludhiana'),(436,'Ludhiana'),(365,'Ludhiana'),(382,'Ludhiana'),(383,'Ludhiana'),(384,'Ludhiana'),(385,'Ludhiana'),(386,'Ludhiana'),(373,'Ludhiana'),(374,'Ludhiana'),(379,'Ludhiana'),(317,'Ludhiana'),(248,'Ludhiana')),
upd AS (
  UPDATE leads l SET office_territory = lower(s.office)  -- stored as slugs: ludhiana, patiala...
  FROM src s
  WHERE l.id = s.id
    AND (l.office_territory IS NULL OR trim(l.office_territory) = '')
    AND COALESCE(l.current_stage,'calling') NOT IN ('won','lost')
  RETURNING l.id, l.office_territory)
SELECT (SELECT count(*) FROM src) AS in_sheet, count(*) AS updated,
       count(*) FILTER (WHERE office_territory='ludhiana') AS ludhiana,
       count(*) FILTER (WHERE office_territory='patiala') AS patiala FROM upd;
