CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.buses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  registration_number TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  accent_color TEXT DEFAULT 'sky',
  layout_matrix JSONB NOT NULL,
  is_active BOOLEAN DEFAULT true,
  opens_at TIMESTAMPTZ NULL,
  open_timezone TEXT NOT NULL DEFAULT 'Asia/Colombo',
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.buses ADD COLUMN IF NOT EXISTS registration_number TEXT NOT NULL DEFAULT '';
ALTER TABLE public.buses ADD COLUMN IF NOT EXISTS display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.buses ADD COLUMN IF NOT EXISTS accent_color TEXT DEFAULT 'sky';
ALTER TABLE public.buses ALTER COLUMN accent_color DROP NOT NULL;
ALTER TABLE public.buses ALTER COLUMN accent_color SET DEFAULT 'sky';
ALTER TABLE public.buses ADD COLUMN IF NOT EXISTS opens_at TIMESTAMPTZ NULL;
ALTER TABLE public.buses ADD COLUMN IF NOT EXISTS open_timezone TEXT NOT NULL DEFAULT 'Asia/Colombo';

CREATE TABLE IF NOT EXISTS public.booking_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  group_min_seats INT NOT NULL DEFAULT 2 CHECK (group_min_seats >= 2),
  group_max_seats INT DEFAULT NULL CHECK (group_max_seats IS NULL OR group_max_seats >= group_min_seats),
  lock_full_buses BOOLEAN NOT NULL DEFAULT true,
  hide_seats_in_report BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO public.booking_settings (id, group_min_seats, group_max_seats, lock_full_buses, hide_seats_in_report)
VALUES (1, 2, NULL, true, true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.booking_settings
  ADD COLUMN IF NOT EXISTS lock_full_buses BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.booking_settings
  ADD COLUMN IF NOT EXISTS hide_seats_in_report BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_id UUID REFERENCES public.buses(id) ON DELETE CASCADE,
  seat_code TEXT NOT NULL,
  student_id TEXT NOT NULL UNIQUE,
  student_name TEXT NOT NULL,
  booking_group_id UUID NOT NULL,
  booking_type TEXT NOT NULL DEFAULT 'single' CHECK (booking_type IN ('single', 'couple', 'group')),
  is_bus_leader BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (bus_id, seat_code)
);

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS booking_type TEXT NOT NULL DEFAULT 'single';
ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS is_bus_leader BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.reservations
  DROP CONSTRAINT IF EXISTS reservations_booking_type_check;
ALTER TABLE public.reservations
  ADD CONSTRAINT reservations_booking_type_check CHECK (booking_type IN ('single', 'couple', 'group'));

ALTER TABLE public.buses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "buses_select_public" ON public.buses;
CREATE POLICY "buses_select_public" ON public.buses
  FOR SELECT TO public
  USING (true);

DROP POLICY IF EXISTS "booking_settings_select_public" ON public.booking_settings;
CREATE POLICY "booking_settings_select_public" ON public.booking_settings
  FOR SELECT TO public
  USING (true);

DROP POLICY IF EXISTS "booking_settings_update_authenticated" ON public.booking_settings;
CREATE POLICY "booking_settings_update_authenticated" ON public.booking_settings
  FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "buses_insert_public" ON public.buses;
DROP POLICY IF EXISTS "buses_insert_authenticated" ON public.buses;
CREATE POLICY "buses_insert_authenticated" ON public.buses
  FOR INSERT TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "buses_delete_public" ON public.buses;
DROP POLICY IF EXISTS "buses_delete_authenticated" ON public.buses;
CREATE POLICY "buses_delete_authenticated" ON public.buses
  FOR DELETE TO authenticated
  USING (true);

DROP POLICY IF EXISTS "reservations_select_public" ON public.reservations;
DROP POLICY IF EXISTS "reservations_select_authenticated" ON public.reservations;
CREATE POLICY "reservations_select_authenticated" ON public.reservations
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "reservations_update_public" ON public.reservations;
DROP POLICY IF EXISTS "reservations_update_authenticated" ON public.reservations;
CREATE POLICY "reservations_update_authenticated" ON public.reservations
  FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "reservations_delete_public" ON public.reservations;
DROP POLICY IF EXISTS "reservations_delete_authenticated" ON public.reservations;
CREATE POLICY "reservations_delete_authenticated" ON public.reservations
  FOR DELETE TO authenticated
  USING (true);

REVOKE INSERT, DELETE ON public.buses FROM PUBLIC;
REVOKE INSERT, DELETE ON public.buses FROM anon;
REVOKE UPDATE, DELETE ON public.reservations FROM PUBLIC;
REVOKE UPDATE, DELETE ON public.reservations FROM anon;

GRANT SELECT ON public.buses TO anon, authenticated;
GRANT INSERT, DELETE ON public.buses TO authenticated;
GRANT SELECT ON public.booking_settings TO anon, authenticated;
GRANT UPDATE ON public.booking_settings TO authenticated;

REVOKE SELECT ON public.reservations FROM PUBLIC, anon;
GRANT SELECT ON public.reservations TO authenticated;
GRANT UPDATE, DELETE ON public.reservations TO authenticated;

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

DROP FUNCTION IF EXISTS public.book_seats(UUID, JSONB);
CREATE OR REPLACE FUNCTION public.book_seats(p_bus_id UUID, p_seats JSONB, p_booking_type TEXT DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $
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

DROP FUNCTION IF EXISTS public.lookup_booking_by_index(TEXT);

CREATE OR REPLACE FUNCTION public.lookup_booking_by_index(p_student_id TEXT)
RETURNS TABLE (
  id UUID,
  bus_id UUID,
  seat_code TEXT,
  student_id TEXT,
  student_name TEXT,
  booking_group_id UUID,
  booking_type TEXT,
  is_bus_leader BOOLEAN,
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
    r.is_bus_leader,
    r.created_at
  FROM public.reservations AS r
  INNER JOIN matched AS m ON m.booking_group_id = r.booking_group_id
  ORDER BY r.seat_code;
$$;

REVOKE ALL ON FUNCTION public.lookup_booking_by_index(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_booking_by_index(TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.prevent_hiding_reserved_bus()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_count INT;
BEGIN
  IF OLD.is_active = true AND NEW.is_active = false THEN
    SELECT count(*) INTO v_count
    FROM public.reservations
    WHERE bus_id = NEW.id;

    IF v_count > 0 THEN
      RAISE EXCEPTION 'Cannot hide bus: % active reservation(s) exist.', v_count;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_hiding_reserved_bus ON public.buses;
CREATE TRIGGER trg_prevent_hiding_reserved_bus
BEFORE UPDATE OF is_active ON public.buses
FOR EACH ROW
EXECUTE FUNCTION public.prevent_hiding_reserved_bus();

CREATE OR REPLACE FUNCTION public.notify_bus_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM pg_notify('bus_change', COALESCE(NEW.id, OLD.id)::text);
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_bus_change ON public.buses;
CREATE TRIGGER trg_notify_bus_change
AFTER INSERT OR UPDATE OR DELETE ON public.buses
FOR EACH ROW
EXECUTE FUNCTION public.notify_bus_change();

CREATE OR REPLACE FUNCTION public.reset_bus_leader_on_bus_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.bus_id IS DISTINCT FROM OLD.bus_id THEN
    NEW.is_bus_leader := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reset_bus_leader_on_bus_change ON public.reservations;
CREATE TRIGGER trg_reset_bus_leader_on_bus_change
BEFORE UPDATE OF bus_id ON public.reservations
FOR EACH ROW
EXECUTE FUNCTION public.reset_bus_leader_on_bus_change();

ALTER PUBLICATION supabase_realtime DROP TABLE IF EXISTS public.reservations;

WITH layout(layout_matrix) AS (
  SELECT $$
  [
    [
      { "type": "door", "colSpan": 2, "label": "Front Door" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "driver", "colSpan": 3, "label": "Driver" }
    ],
    [
      { "type": "seat", "colSpan": 1, "seatCode": "1A" },
      { "type": "seat", "colSpan": 1, "seatCode": "1B" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "seat", "colSpan": 1, "seatCode": "1C" },
      { "type": "seat", "colSpan": 1, "seatCode": "1D" },
      { "type": "seat", "colSpan": 1, "seatCode": "1E" }
    ],
    [
      { "type": "seat", "colSpan": 1, "seatCode": "2A" },
      { "type": "seat", "colSpan": 1, "seatCode": "2B" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "seat", "colSpan": 1, "seatCode": "2C" },
      { "type": "seat", "colSpan": 1, "seatCode": "2D" },
      { "type": "seat", "colSpan": 1, "seatCode": "2E" }
    ],
    [
      { "type": "seat", "colSpan": 1, "seatCode": "3A" },
      { "type": "seat", "colSpan": 1, "seatCode": "3B" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "seat", "colSpan": 1, "seatCode": "3C" },
      { "type": "seat", "colSpan": 1, "seatCode": "3D" },
      { "type": "seat", "colSpan": 1, "seatCode": "3E" }
    ],
    [
      { "type": "seat", "colSpan": 1, "seatCode": "4A" },
      { "type": "seat", "colSpan": 1, "seatCode": "4B" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "seat", "colSpan": 1, "seatCode": "4C" },
      { "type": "seat", "colSpan": 1, "seatCode": "4D" },
      { "type": "seat", "colSpan": 1, "seatCode": "4E" }
    ],
    [
      { "type": "seat", "colSpan": 1, "seatCode": "5A" },
      { "type": "seat", "colSpan": 1, "seatCode": "5B" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "seat", "colSpan": 1, "seatCode": "5C" },
      { "type": "seat", "colSpan": 1, "seatCode": "5D" },
      { "type": "seat", "colSpan": 1, "seatCode": "5E" }
    ],
    [
      { "type": "seat", "colSpan": 1, "seatCode": "6A" },
      { "type": "seat", "colSpan": 1, "seatCode": "6B" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "seat", "colSpan": 1, "seatCode": "6C" },
      { "type": "seat", "colSpan": 1, "seatCode": "6D" },
      { "type": "seat", "colSpan": 1, "seatCode": "6E" }
    ],
    [
      { "type": "seat", "colSpan": 1, "seatCode": "7A" },
      { "type": "seat", "colSpan": 1, "seatCode": "7B" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "seat", "colSpan": 1, "seatCode": "7C" },
      { "type": "seat", "colSpan": 1, "seatCode": "7D" },
      { "type": "seat", "colSpan": 1, "seatCode": "7E" }
    ],
    [
      { "type": "seat", "colSpan": 1, "seatCode": "8A" },
      { "type": "seat", "colSpan": 1, "seatCode": "8B" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "seat", "colSpan": 1, "seatCode": "8C" },
      { "type": "seat", "colSpan": 1, "seatCode": "8D" },
      { "type": "seat", "colSpan": 1, "seatCode": "8E" }
    ],
    [
      { "type": "seat", "colSpan": 1, "seatCode": "9A" },
      { "type": "seat", "colSpan": 1, "seatCode": "9B" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "seat", "colSpan": 1, "seatCode": "9C" },
      { "type": "seat", "colSpan": 1, "seatCode": "9D" },
      { "type": "seat", "colSpan": 1, "seatCode": "9E" }
    ],
    [
      { "type": "door", "colSpan": 2, "label": "Rear Door" },
      { "type": "aisle", "colSpan": 1 },
      { "type": "seat", "colSpan": 1, "seatCode": "10C" },
      { "type": "seat", "colSpan": 1, "seatCode": "10D" },
      { "type": "seat", "colSpan": 1, "seatCode": "10E" }
    ],
    [
      { "type": "seat", "colSpan": 1, "seatCode": "11A" },
      { "type": "seat", "colSpan": 1, "seatCode": "11B" },
      { "type": "seat", "colSpan": 1, "seatCode": "11C" },
      { "type": "seat", "colSpan": 1, "seatCode": "11D" },
      { "type": "seat", "colSpan": 1, "seatCode": "11E" },
      { "type": "seat", "colSpan": 1, "seatCode": "11F" }
    ]
  ]
  $$::jsonb
),
targets(name) AS (
  SELECT 'Bus ' || lpad(n::text, 2, '0') FROM generate_series(1, 5) AS n
)
INSERT INTO public.buses (name, layout_matrix)
SELECT t.name, l.layout_matrix
FROM targets t
CROSS JOIN layout l
WHERE NOT EXISTS (
  SELECT 1 FROM public.buses b WHERE b.name = t.name
);

UPDATE public.buses
SET
  registration_number = 'HB-' || lpad(split_part(name, ' ', 2), 2, '0'),
  display_name = name || ' · Hanthana Coach'
WHERE name ~ '^Bus [0-9]+$'
  AND (registration_number IS NULL OR registration_number = '');

UPDATE public.buses
SET accent_color = (
  ARRAY['sky', 'amber', 'violet', 'orange', 'fuchsia']
)[(split_part(name, ' ', 2)::int - 1) % 5 + 1]
WHERE name ~ '^Bus [0-9]+$'
  AND (
    accent_color IS NULL
    OR lower(accent_color) IN (
      '#14b8a6', '#38bdf8', '#a78bfa', '#fbbf24', '#fb7185', 'teal', 'rose'
    )
  );

UPDATE public.buses
SET accent_color = CASE lower(accent_color)
  WHEN 'teal' THEN 'sky'
  WHEN 'rose' THEN 'fuchsia'
  ELSE accent_color
END
WHERE lower(accent_color) IN ('teal', 'rose');
