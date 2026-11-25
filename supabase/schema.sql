CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.buses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  layout_matrix JSONB NOT NULL,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_id UUID REFERENCES public.buses(id) ON DELETE CASCADE,
  seat_code TEXT NOT NULL,
  student_id TEXT NOT NULL UNIQUE,
  student_name TEXT NOT NULL,
  booking_group_id UUID NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (bus_id, seat_code)
);

ALTER TABLE public.buses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "buses_select_public" ON public.buses;
CREATE POLICY "buses_select_public" ON public.buses
  FOR SELECT TO public
  USING (true);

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
CREATE POLICY "reservations_select_public" ON public.reservations
  FOR SELECT TO public
  USING (true);

DROP POLICY IF EXISTS "reservations_delete_public" ON public.reservations;
DROP POLICY IF EXISTS "reservations_delete_authenticated" ON public.reservations;
CREATE POLICY "reservations_delete_authenticated" ON public.reservations
  FOR DELETE TO authenticated
  USING (true);

REVOKE INSERT, DELETE ON public.buses FROM PUBLIC;
REVOKE INSERT, DELETE ON public.buses FROM anon;
REVOKE DELETE ON public.reservations FROM PUBLIC;
REVOKE DELETE ON public.reservations FROM anon;

GRANT SELECT ON public.buses TO anon, authenticated;
GRANT INSERT, DELETE ON public.buses TO authenticated;
GRANT SELECT ON public.reservations TO anon, authenticated;
GRANT DELETE ON public.reservations TO authenticated;

CREATE OR REPLACE FUNCTION public.book_seats(p_bus_id UUID, p_seats JSONB)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group_id UUID := gen_random_uuid();
  v_seat JSONB;
  v_seat_code TEXT;
  v_student_id TEXT;
  v_student_name TEXT;
BEGIN
  IF jsonb_typeof(p_seats) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A booking must submit a JSON array of seats.';
  END IF;

  IF jsonb_array_length(p_seats) NOT BETWEEN 1 AND 2 THEN
    RAISE EXCEPTION 'A booking must contain one or two seats.';
  END IF;

  FOR v_seat IN SELECT value FROM jsonb_array_elements(p_seats) AS s(value)
  LOOP
    v_seat_code := v_seat ->> 'seat_code';
    v_student_id := v_seat ->> 'student_id';
    v_student_name := v_seat ->> 'student_name';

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
        RAISE EXCEPTION 'One or more selected seats were just booked by someone else.';
    END;
  END LOOP;

  RETURN v_group_id;
END;
$$;

REVOKE ALL ON FUNCTION public.book_seats(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.book_seats(UUID, JSONB) TO anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'reservations'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.reservations;
  END IF;
END $$;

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
