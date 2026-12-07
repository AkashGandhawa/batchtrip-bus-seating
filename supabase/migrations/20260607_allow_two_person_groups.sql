-- Allow 2-person non-adjacent groups while keeping Couple as adjacent-only.
-- Run manually in Supabase SQL Editor (same pattern as prior migrations).

BEGIN;

ALTER TABLE public.booking_settings
  DROP CONSTRAINT IF EXISTS booking_settings_group_min_seats_check;
ALTER TABLE public.booking_settings
  ALTER COLUMN group_min_seats SET DEFAULT 2;
ALTER TABLE public.booking_settings
  ADD CONSTRAINT booking_settings_group_min_seats_check CHECK (group_min_seats >= 2);

UPDATE public.booking_settings
SET group_min_seats = LEAST(COALESCE(group_min_seats, 2), 2)
WHERE id = 1 AND COALESCE(group_min_seats, 3) > 2;

DROP FUNCTION IF EXISTS public.book_seats(UUID, JSONB);
CREATE OR REPLACE FUNCTION public.book_seats(p_bus_id UUID, p_seats JSONB, p_booking_type TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_id UUID := gen_random_uuid();
  v_bus_id UUID;
  v_bus_is_active BOOLEAN;
  v_bus_opens_at TIMESTAMPTZ;
  v_seat JSONB;
  v_seat_code TEXT;
  v_student_id TEXT;
  v_student_name TEXT;
  v_position_count INT;
  v_min_row INT;
  v_max_row INT;
  v_min_cell INT;
  v_max_cell INT;
  v_group_min INT := 2;
  v_group_max INT;
  v_lock_full_buses BOOLEAN := true;
  v_available INT;
  v_booking_type TEXT;
  v_requested_type TEXT;
  v_count INT;
BEGIN
  IF jsonb_typeof(p_seats) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A booking must submit a JSON array of seats.';
  END IF;

  v_count := jsonb_array_length(p_seats);
  IF v_count < 1 THEN
    RAISE EXCEPTION 'A booking must contain at least one seat.';
  END IF;
  v_requested_type := lower(nullif(btrim(COALESCE(p_booking_type, '')), ''));

  SELECT
    COALESCE(group_min_seats, 2),
    group_max_seats,
    COALESCE(lock_full_buses, true)
  INTO v_group_min, v_group_max, v_lock_full_buses
  FROM public.booking_settings
  WHERE id = 1;

  v_group_min := GREATEST(2, COALESCE(v_group_min, 2));

  SELECT b.id, b.is_active, b.opens_at
  INTO v_bus_id, v_bus_is_active, v_bus_opens_at
  FROM public.buses AS b
  WHERE b.id = p_bus_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This bus is not available for booking.';
  END IF;

  IF v_bus_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'This bus is currently hidden/unavailable for booking.';
  END IF;

  IF v_bus_opens_at IS NOT NULL AND now() < v_bus_opens_at THEN
    RAISE EXCEPTION 'Reservations for this bus have not opened yet.';
  END IF;

  SELECT count(*) INTO v_available
  FROM public.buses AS b
  CROSS JOIN LATERAL jsonb_array_elements(b.layout_matrix) WITH ORDINALITY AS layout_rows(row_json, row_ord)
  CROSS JOIN LATERAL jsonb_array_elements(layout_rows.row_json) WITH ORDINALITY AS layout_cells(cell_json, cell_ord)
  WHERE b.id = p_bus_id
    AND layout_cells.cell_json ->> 'type' = 'seat'
    AND COALESCE((layout_cells.cell_json ->> 'disabled')::boolean, false) = false
    AND NOT EXISTS (
      SELECT 1 FROM public.reservations r
      WHERE r.bus_id = p_bus_id AND r.seat_code = layout_cells.cell_json ->> 'seatCode'
    );

  IF v_lock_full_buses AND v_available <= 0 THEN
    RAISE EXCEPTION 'This bus is fully booked.';
  END IF;

  IF v_count > v_available THEN
    RAISE EXCEPTION 'Not enough remaining seats on this bus (% remaining).', v_available;
  END IF;

  IF v_requested_type IS NOT NULL AND v_requested_type NOT IN ('single', 'couple', 'group') THEN
    RAISE EXCEPTION 'Invalid booking type.';
  END IF;

  IF v_requested_type = 'single' THEN
    v_booking_type := 'single';
  ELSIF v_requested_type = 'couple' THEN
    v_booking_type := 'couple';
  ELSIF v_requested_type = 'group' THEN
    v_booking_type := 'group';
  ELSE
    IF v_count = 1 THEN
      v_booking_type := 'single';
    ELSIF v_count = 2 THEN
      v_booking_type := 'couple';
    ELSE
      v_booking_type := 'group';
    END IF;
  END IF;

  IF v_booking_type = 'single' AND v_count <> 1 THEN
    RAISE EXCEPTION 'Single bookings must include exactly 1 seat.';
  END IF;

  IF v_booking_type = 'couple' AND v_count <> 2 THEN
    RAISE EXCEPTION 'Couple bookings must include exactly 2 seats.';
  END IF;

  IF v_booking_type = 'group' THEN
    IF v_count < GREATEST(2, COALESCE(v_group_min, 2)) THEN
      RAISE EXCEPTION 'Group bookings must include at least % seats.', GREATEST(2, COALESCE(v_group_min, 2));
    END IF;
    IF v_group_max IS NOT NULL AND v_count > v_group_max THEN
      RAISE EXCEPTION 'Group bookings can include at most % seats.', v_group_max;
    END IF;
  END IF;

  IF v_count <> (
    SELECT count(DISTINCT btrim(value ->> 'seat_code'))
    FROM jsonb_array_elements(p_seats) AS s(value)
  ) THEN
    RAISE EXCEPTION 'Please select different seats for this booking.';
  END IF;

  IF v_count <> (
    SELECT count(DISTINCT upper(btrim(value ->> 'student_id')))
    FROM jsonb_array_elements(p_seats) AS s(value)
  ) THEN
    RAISE EXCEPTION 'Each student in this booking needs a different index number.';
  END IF;

  FOR v_seat IN SELECT value FROM jsonb_array_elements(p_seats) AS s(value)
  LOOP
    v_seat_code := btrim(v_seat ->> 'seat_code');
    v_student_id := upper(btrim(v_seat ->> 'student_id'));
    v_student_name := btrim(v_seat ->> 'student_name');

    IF v_student_name = '' THEN
      RAISE EXCEPTION 'Please enter the full name for every selected seat.';
    END IF;

    IF v_student_id !~ '^[0-9]{6}[A-Za-z]$' THEN
      RAISE EXCEPTION 'Index number % must be 6 digits followed by a letter.', v_student_id;
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.buses AS b
      CROSS JOIN LATERAL jsonb_array_elements(b.layout_matrix) WITH ORDINALITY AS layout_rows(row_json, row_ord)
      CROSS JOIN LATERAL jsonb_array_elements(layout_rows.row_json) WITH ORDINALITY AS layout_cells(cell_json, cell_ord)
      WHERE b.id = p_bus_id
        AND layout_cells.cell_json ->> 'type' = 'seat'
        AND layout_cells.cell_json ->> 'seatCode' = v_seat_code
    ) THEN
      RAISE EXCEPTION 'Seat % is not available on this bus.', v_seat_code;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.buses AS b
      CROSS JOIN LATERAL jsonb_array_elements(b.layout_matrix) WITH ORDINALITY AS layout_rows(row_json, row_ord)
      CROSS JOIN LATERAL jsonb_array_elements(layout_rows.row_json) WITH ORDINALITY AS layout_cells(cell_json, cell_ord)
      WHERE b.id = p_bus_id
        AND layout_cells.cell_json ->> 'type' = 'seat'
        AND layout_cells.cell_json ->> 'seatCode' = v_seat_code
        AND COALESCE((layout_cells.cell_json ->> 'disabled')::boolean, false) = true
    ) THEN
      RAISE EXCEPTION 'One or more selected seats are disabled for backup or luggage use.';
    END IF;
  END LOOP;

  IF v_booking_type = 'couple' THEN
    WITH seat_positions AS (
      SELECT
        layout_rows.row_ord AS row_number,
        layout_cells.cell_ord AS cell_number
      FROM public.buses AS b
      CROSS JOIN LATERAL jsonb_array_elements(b.layout_matrix) WITH ORDINALITY AS layout_rows(row_json, row_ord)
      CROSS JOIN LATERAL jsonb_array_elements(layout_rows.row_json) WITH ORDINALITY AS layout_cells(cell_json, cell_ord)
      WHERE b.id = p_bus_id
        AND layout_cells.cell_json ->> 'type' = 'seat'
        AND layout_cells.cell_json ->> 'seatCode' IN (
          p_seats -> 0 ->> 'seat_code',
          p_seats -> 1 ->> 'seat_code'
        )
    )
    SELECT count(*), min(row_number), max(row_number), min(cell_number), max(cell_number)
    INTO v_position_count, v_min_row, v_max_row, v_min_cell, v_max_cell
    FROM seat_positions;

    IF v_position_count <> 2 OR v_min_row <> v_max_row OR v_max_cell - v_min_cell <> 1 THEN
      RAISE EXCEPTION 'Couple seats must be two adjacent seats in the same row.';
    END IF;
  END IF;

  FOR v_seat IN SELECT value FROM jsonb_array_elements(p_seats) AS s(value)
  LOOP
    v_seat_code := btrim(v_seat ->> 'seat_code');
    v_student_id := upper(btrim(v_seat ->> 'student_id'));
    v_student_name := btrim(v_seat ->> 'student_name');

    BEGIN
      INSERT INTO public.reservations (bus_id, seat_code, student_id, student_name, booking_group_id, booking_type)
      VALUES (p_bus_id, v_seat_code, v_student_id, v_student_name, v_group_id, v_booking_type);
    EXCEPTION
      WHEN unique_violation THEN
        IF EXISTS (
          SELECT 1 FROM public.reservations r WHERE r.student_id = v_student_id
        ) THEN
          RAISE EXCEPTION 'A student index number already has an active reservation.';
        END IF;
        IF EXISTS (
          SELECT 1 FROM public.reservations r
          WHERE r.bus_id = p_bus_id AND r.seat_code = v_seat_code
        ) THEN
          RAISE EXCEPTION 'One or more selected seats were just booked by someone else.';
        END IF;
        RAISE EXCEPTION 'This booking could not be completed. Please try again.';
    END;
  END LOOP;

  RETURN v_group_id;
END;
$$;

REVOKE ALL ON FUNCTION public.book_seats(UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.book_seats(UUID, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.book_seats(UUID, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_seats(UUID, JSONB, TEXT) TO anon, authenticated;

-- Public projection must expose stored booking_type (do not coerce 2-seat groups into couples).
DROP VIEW IF EXISTS public.public_reservations;
CREATE VIEW public.public_reservations
WITH (security_barrier = true) AS
SELECT
  r.id,
  r.bus_id,
  r.seat_code,
  r.student_name,
  r.booking_group_id,
  r.booking_type,
  r.is_bus_leader,
  r.created_at
FROM public.reservations AS r;

REVOKE ALL ON public.public_reservations FROM PUBLIC;
GRANT SELECT ON public.public_reservations TO anon, authenticated;

COMMIT;
