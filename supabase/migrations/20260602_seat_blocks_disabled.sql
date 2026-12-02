-- Independent seat-block disabling for backup/luggage operational use.
-- Backward compatible: missing `disabled` fields mean the seat is active/bookable.

CREATE OR REPLACE FUNCTION public.book_seats(p_bus_id UUID, p_seats JSONB)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_id UUID := gen_random_uuid();
  v_bus_id UUID;
  v_seat JSONB;
  v_seat_code TEXT;
  v_student_id TEXT;
  v_student_name TEXT;
  v_min_row INT;
  v_max_row INT;
  v_min_cell INT;
  v_max_cell INT;
  v_position_count INT;
BEGIN
  IF p_seats IS NULL
    OR jsonb_typeof(p_seats) <> 'array'
    OR jsonb_array_length(p_seats) NOT BETWEEN 1 AND 2 THEN
    RAISE EXCEPTION 'A booking must contain one or two seats.';
  END IF;

  IF jsonb_array_length(p_seats) = 2
    AND (p_seats -> 0 ->> 'seat_code') = (p_seats -> 1 ->> 'seat_code') THEN
    RAISE EXCEPTION 'Please select two different seats for a couple booking.';
  END IF;

  IF jsonb_array_length(p_seats) = 2
    AND upper(btrim(p_seats -> 0 ->> 'student_id')) = upper(btrim(p_seats -> 1 ->> 'student_id')) THEN
    RAISE EXCEPTION 'Each student in a couple booking needs a different index number.';
  END IF;

  SELECT b.id INTO v_bus_id
  FROM public.buses AS b
  WHERE b.id = p_bus_id AND b.is_active
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This bus is not available for booking.';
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

  IF jsonb_array_length(p_seats) = 2 THEN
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
      INSERT INTO public.reservations (bus_id, seat_code, student_id, student_name, booking_group_id)
      VALUES (p_bus_id, v_seat_code, v_student_id, v_student_name, v_group_id);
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
GRANT EXECUTE ON FUNCTION public.book_seats(UUID, JSONB) TO anon, authenticated;
