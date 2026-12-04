-- Group booking support: booking settings, booking_type, group-capable book_seats, and lookup updates.

CREATE TABLE IF NOT EXISTS public.booking_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  group_min_seats INT NOT NULL DEFAULT 3 CHECK (group_min_seats >= 3),
  group_max_seats INT DEFAULT NULL CHECK (group_max_seats IS NULL OR group_max_seats >= group_min_seats),
  updated_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO public.booking_settings (id, group_min_seats, group_max_seats)
VALUES (1, 3, NULL)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.booking_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "booking_settings_select_public" ON public.booking_settings;
CREATE POLICY "booking_settings_select_public" ON public.booking_settings
  FOR SELECT TO public
  USING (true);

DROP POLICY IF EXISTS "booking_settings_update_authenticated" ON public.booking_settings;
CREATE POLICY "booking_settings_update_authenticated" ON public.booking_settings
  FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (true);

GRANT SELECT ON public.booking_settings TO anon, authenticated;
GRANT UPDATE ON public.booking_settings TO authenticated;

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS booking_type TEXT NOT NULL DEFAULT 'single';

ALTER TABLE public.reservations
  DROP CONSTRAINT IF EXISTS reservations_booking_type_check;

ALTER TABLE public.reservations
  ADD CONSTRAINT reservations_booking_type_check CHECK (booking_type IN ('single', 'couple', 'group'));

-- Backfill booking_type from group size where possible.
UPDATE public.reservations AS r
SET booking_type = CASE
  WHEN counts.cnt >= 3 THEN 'group'
  WHEN counts.cnt = 2 THEN 'couple'
  ELSE 'single'
END
FROM (
  SELECT booking_group_id, count(*) AS cnt
  FROM public.reservations
  GROUP BY booking_group_id
) AS counts
WHERE r.booking_group_id = counts.booking_group_id
  AND (r.booking_type IS NULL OR r.booking_type = 'single');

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
  r.created_at
FROM public.reservations AS r;

GRANT SELECT ON public.public_reservations TO anon, authenticated;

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
  v_position_count INT;
  v_min_row INT;
  v_max_row INT;
  v_min_cell INT;
  v_max_cell INT;
  v_group_min INT := 3;
  v_group_max INT;
  v_available INT;
  v_booking_type TEXT;
  v_count INT;
BEGIN
  IF jsonb_typeof(p_seats) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A booking must submit a JSON array of seats.';
  END IF;

  v_count := jsonb_array_length(p_seats);
  IF v_count < 1 THEN
    RAISE EXCEPTION 'A booking must contain at least one seat.';
  END IF;

  SELECT COALESCE(group_min_seats, 3), group_max_seats
  INTO v_group_min, v_group_max
  FROM public.booking_settings
  WHERE id = 1;

  v_group_min := GREATEST(3, COALESCE(v_group_min, 3));

  SELECT b.id INTO v_bus_id
  FROM public.buses AS b
  WHERE b.id = p_bus_id AND b.is_active
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This bus is not available for booking.';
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

  IF v_count = 1 THEN
    v_booking_type := 'single';
  ELSIF v_count = 2 THEN
    v_booking_type := 'couple';
  ELSE
    v_booking_type := 'group';
    IF v_count < v_group_min THEN
      RAISE EXCEPTION 'Group bookings must include at least % seats.', v_group_min;
    END IF;
    IF v_group_max IS NOT NULL AND v_count > v_group_max THEN
      RAISE EXCEPTION 'Group bookings can include at most % seats.', v_group_max;
    END IF;
    IF v_count > v_available THEN
      RAISE EXCEPTION 'Group booking exceeds available seats on this bus.';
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

  IF v_count = 2 THEN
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
GRANT EXECUTE ON FUNCTION public.book_seats(UUID, JSONB) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.lookup_booking_by_index(p_student_id TEXT)
RETURNS TABLE (
  id UUID,
  bus_id UUID,
  seat_code TEXT,
  student_id TEXT,
  student_name TEXT,
  booking_group_id UUID,
  booking_type TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH matched AS (
    SELECT booking_group_id
    FROM public.reservations
    WHERE student_id = btrim(p_student_id)
    LIMIT 1
  )
  SELECT
    r.id,
    r.bus_id,
    r.seat_code,
    r.student_id,
    r.student_name,
    r.booking_group_id,
    r.booking_type,
    r.created_at
  FROM public.reservations AS r
  INNER JOIN matched AS m ON m.booking_group_id = r.booking_group_id
  ORDER BY r.seat_code;
$$;

REVOKE ALL ON FUNCTION public.lookup_booking_by_index(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_booking_by_index(TEXT) TO anon, authenticated;