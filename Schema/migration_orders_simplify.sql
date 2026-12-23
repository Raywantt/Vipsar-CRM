-- ============================================================
-- migration_orders_simplify.sql   (post-sales, 2026-12-23)
--
-- Three changes the owner asked for after the first walk-through:
--
--   1. THE BOOKING STEP IS A YES. The accountant no longer types an amount, how
--      it was paid or a note: she says "yes, received" once. A "No" saves
--      nothing. Only an owner can undo a Yes.
--        order_record_booking(order)   NEW, one argument. Accountant or owner.
--        order_undo_booking(order)     NEW. Owner only. Refused once a visit is
--                                      planned or recorded.
--      The old four-argument order_record_booking / order_correct_booking are
--      left in place (so the build still on screen keeps working until the new
--      one is deployed) but nothing in the app calls them any more.
--
--   2. THE NEXT VISIT IS OPTIONAL when a visit finds the site not ready.
--      order_record_visit() keeps its signature; "not known yet" is gone, the
--      next date and engineer may both be left empty (one without the other is
--      refused). Nothing plans a visit until the coordinator does.
--
--   3. A PLANNED VISIT CAN BE CANCELLED by the order's coordinator or an owner:
--        order_cancel_visit(order, visit)
--      The row is removed (the trail keeps what it was), so the numbering stays
--      tidy and the first visit can be set again.
--
-- Run it BEFORE the deploy: every function the new build calls is added here,
-- and everything the previous build calls still exists.
-- RE-RUN NOTE: order_record_visit() and order_events_event_check are also
-- defined by migration_post_sales_step3.sql - re-run THIS file after it.
-- Safe to run twice.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- STEP 1: a recorded booking no longer needs an amount or a mode
-- ------------------------------------------------------------
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_booking_complete;
ALTER TABLE orders ADD CONSTRAINT orders_booking_complete CHECK (
  (booking_recorded_at IS NULL AND booking_amount IS NULL AND booking_mode IS NULL AND booking_recorded_by IS NULL)
  OR booking_recorded_at IS NOT NULL
);

ALTER TABLE order_events DROP CONSTRAINT IF EXISTS order_events_event_check;
ALTER TABLE order_events ADD CONSTRAINT order_events_event_check
  CHECK (event IN ('booking_recorded','booking_corrected','booking_undone',
                   'document_ticked','document_unticked',
                   'visit_set','visit_changed','visit_recorded','visit_cancelled'));


-- ------------------------------------------------------------
-- STEP 2: record / undo the booking
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_record_booking(p_order_id integer)
RETURNS orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
BEGIN
  IF COALESCE(current_employee_role(), '') NOT IN ('accountant', 'owner') THEN
    RAISE EXCEPTION 'Only the accountant or an owner can record the booking amount.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF o.booking_recorded_at IS NOT NULL THEN
    RAISE EXCEPTION 'The booking amount for this order is already marked received. Only an owner can undo it.'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE orders
     SET booking_recorded_at = now(),
         booking_recorded_by = current_employee_id(),
         updated_at          = now()
   WHERE id = o.id
  RETURNING * INTO o;

  INSERT INTO order_events (order_id, event, is_test, created_by)
  VALUES (o.id, 'booking_recorded', o.is_test, current_employee_id());

  RETURN o;
END;
$$;

CREATE OR REPLACE FUNCTION order_undo_booking(p_order_id integer)
RETURNS orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
BEGIN
  IF COALESCE(current_employee_role(), '') <> 'owner' THEN
    RAISE EXCEPTION 'Only an owner can undo a booking amount marked received.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF o.booking_recorded_at IS NULL THEN
    RAISE EXCEPTION 'The booking amount has not been marked received on this order.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM order_visits v WHERE v.order_id = o.id AND v.status <> 'cancelled') THEN
    RAISE EXCEPTION 'A site visit has already been planned or recorded on this order, so the booking can''t be undone.'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE orders
     SET booking_recorded_at  = NULL,
         booking_recorded_by  = NULL,
         booking_amount       = NULL,
         booking_mode         = NULL,
         booking_note         = NULL,
         booking_corrected_at = NULL,
         booking_corrected_by = NULL,
         updated_at           = now()
   WHERE id = o.id
  RETURNING * INTO o;

  INSERT INTO order_events (order_id, event, is_test, created_by)
  VALUES (o.id, 'booking_undone', o.is_test, current_employee_id());

  RETURN o;
END;
$$;


-- ------------------------------------------------------------
-- STEP 3: order_record_visit() - the next visit is optional
-- (a full re-creation of migration_post_sales_step3.sql's function; same
-- signature, so grants and callers are untouched)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_record_visit(
  p_order_id         integer,
  p_visit_id         integer,
  p_done_on          date,
  p_site_engineer_id integer,
  p_site_stage       text,
  p_civil_ready      text,
  p_points           text,
  p_ready            boolean,
  p_remarks          text,
  p_next_date        date,
  p_next_engineer_id integer,
  p_next_unknown     boolean
)
RETURNS order_visits
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o          orders;
  v          order_visits;
  v_planned  order_visits;
  v_today    date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_eng      text;
  v_site     integer;
  v_exec     integer;
  v_initial  boolean;
  v_missing  text[] := ARRAY[]::text[];
  v_ready    boolean := COALESCE(p_ready, false);
  v_plan_next boolean := false;
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT order_handler_ok(o.lead_id) THEN
    RAISE EXCEPTION 'Only the order''s sales coordinator or an owner can record its site visits.' USING ERRCODE = '42501';
  END IF;

  IF o.booking_recorded_at IS NULL THEN v_missing := v_missing || 'the booking amount'::text; END IF;
  IF o.joinery_details_received_at IS NULL THEN v_missing := v_missing || 'the Planned Joinery Details'::text; END IF;
  IF o.design_sheet_received_at IS NULL THEN v_missing := v_missing || 'the Design Sheet'::text; END IF;
  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'A visit can be recorded once these are in: %.', array_to_string(v_missing, ', ')
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_done_on IS NULL OR p_done_on > v_today THEN
    RAISE EXCEPTION 'Pick the day the visit happened - today or earlier.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_site_stage IS NULL OR p_site_stage NOT IN ('DPC','FF Slab','SF Slab','Plaster','Flooring') THEN
    RAISE EXCEPTION 'Pick the site stage found.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_civil_ready IS NULL OR p_civil_ready NOT IN ('yes','partial','no') THEN
    RAISE EXCEPTION 'Say whether the civil work is ready.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_ready IS NULL THEN
    RAISE EXCEPTION 'Say whether the site is ready for final measurement.' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_planned FROM order_visits
   WHERE order_id = o.id AND status = 'planned'
   FOR UPDATE;

  IF p_visit_id IS NOT NULL THEN
    IF v_planned.id IS DISTINCT FROM p_visit_id THEN
      RAISE EXCEPTION 'That visit has already been recorded, moved or cancelled. Reload and try again.' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF v_planned.id IS NOT NULL THEN
    RAISE EXCEPTION 'A visit is already planned - record that one.' USING ERRCODE = 'check_violation';
  END IF;

  SELECT e.name INTO v_eng FROM site_engineers e
   WHERE e.id = p_site_engineer_id
     AND (e.is_active OR e.id = v_planned.site_engineer_id);
  IF v_eng IS NULL THEN
    RAISE EXCEPTION 'Pick a site engineer from the list.' USING ERRCODE = 'check_violation';
  END IF;

  -- The next visit is optional: both parts or neither.
  IF NOT v_ready AND (p_next_date IS NOT NULL OR p_next_engineer_id IS NOT NULL) THEN
    IF p_next_date IS NULL OR p_next_date < v_today
       OR NOT EXISTS (SELECT 1 FROM site_engineers e WHERE e.id = p_next_engineer_id AND e.is_active) THEN
      RAISE EXCEPTION 'For the next visit, pick a date from today and a site engineer - or leave both empty.'
        USING ERRCODE = 'check_violation';
    END IF;
    v_plan_next := true;
  END IF;

  SELECT l.site_id, l.owner_employee_id INTO v_site, v_exec FROM leads l WHERE l.id = o.lead_id;

  IF v_planned.id IS NOT NULL THEN
    UPDATE order_visits
       SET status = 'done', done_on = p_done_on, site_engineer_id = p_site_engineer_id,
           recorded_at = now(), recorded_by = current_employee_id(),
           site_stage_found = p_site_stage, civil_ready = p_civil_ready,
           points_to_fix = NULLIF(btrim(p_points), ''), ready_for_measurement = v_ready,
           remarks = NULLIF(btrim(p_remarks), ''), next_visit_unknown = false
     WHERE id = v_planned.id
    RETURNING * INTO v;
  ELSE
    v_initial := NOT EXISTS (SELECT 1 FROM order_visits x
                              WHERE x.order_id = o.id AND x.kind = 'initial' AND x.status <> 'cancelled');
    INSERT INTO order_visits (order_id, business, kind, status, planned_for, done_on, site_engineer_id,
                              sales_exec_id, is_test, set_at, set_by, recorded_at, recorded_by,
                              site_stage_found, civil_ready, points_to_fix, ready_for_measurement,
                              remarks, next_visit_unknown)
    VALUES (o.id, o.business, CASE WHEN v_initial THEN 'initial' ELSE 'revisit' END, 'done', p_done_on,
            p_done_on, p_site_engineer_id, CASE WHEN v_initial THEN v_exec END, o.is_test, now(),
            current_employee_id(), now(), current_employee_id(), p_site_stage, p_civil_ready,
            NULLIF(btrim(p_points), ''), v_ready, NULLIF(btrim(p_remarks), ''), false)
    RETURNING * INTO v;
  END IF;

  INSERT INTO order_events (order_id, event, note, is_test, created_by)
  VALUES (o.id, 'visit_recorded', format('%s · %s · %s', p_done_on, v_eng, p_site_stage), o.is_test, current_employee_id());

  -- The stage found becomes the lead's site stage (P20), unless a LATER visit
  -- has already said something newer.
  IF v_site IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM order_visits x
        WHERE x.order_id = o.id AND x.status = 'done' AND x.id <> v.id AND x.done_on > p_done_on) THEN
    UPDATE sites SET site_stage = p_site_stage WHERE id = v_site AND site_stage IS DISTINCT FROM p_site_stage;
  END IF;

  IF v_plan_next THEN
    INSERT INTO order_visits (order_id, business, kind, status, planned_for, site_engineer_id, is_test, set_at, set_by)
    VALUES (o.id, o.business, 'revisit', 'planned', p_next_date, p_next_engineer_id, o.is_test, now(), current_employee_id());
    INSERT INTO order_events (order_id, event, note, is_test, created_by)
    SELECT o.id, 'visit_set', format('%s · %s', p_next_date, e.name), o.is_test, current_employee_id()
      FROM site_engineers e WHERE e.id = p_next_engineer_id;
  END IF;

  RETURN v;
END;
$$;


-- ------------------------------------------------------------
-- STEP 4: cancel a planned visit
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_cancel_visit(p_order_id integer, p_visit_id integer)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o     orders;
  v     order_visits;
  v_eng text;
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR NOT order_test_scope_ok(o.is_test) THEN
    RAISE EXCEPTION 'That order could not be found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT order_handler_ok(o.lead_id) THEN
    RAISE EXCEPTION 'Only the order''s sales coordinator or an owner can cancel a site visit.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v FROM order_visits
   WHERE id = p_visit_id AND order_id = o.id AND status = 'planned'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That visit has already been recorded, moved or cancelled. Reload and try again.'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT e.name INTO v_eng FROM site_engineers e WHERE e.id = v.site_engineer_id;

  DELETE FROM order_visits WHERE id = v.id;

  INSERT INTO order_events (order_id, event, note, is_test, created_by)
  VALUES (o.id, 'visit_cancelled', format('%s · %s', v.planned_for, COALESCE(v_eng, '-')), o.is_test, current_employee_id());
END;
$$;


-- ------------------------------------------------------------
-- STEP 5: who may call them
-- ------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION
  order_record_booking(integer),
  order_undo_booking(integer),
  order_cancel_visit(integer, integer)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  order_record_booking(integer),
  order_undo_booking(integer),
  order_cancel_visit(integer, integer)
TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------
-- CHECKS (read-only) - run after the file:
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'orders_booking_complete';   -- no amount / mode in the "recorded" half
--   SELECT proname, pg_get_function_identity_arguments(oid) FROM pg_proc
--    WHERE proname IN ('order_record_booking','order_undo_booking','order_cancel_visit') ORDER BY 1, 2; -- record has two forms, the others one
-- ------------------------------------------------------------
