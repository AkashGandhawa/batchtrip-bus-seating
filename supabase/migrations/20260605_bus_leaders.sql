-- Per-bus student leader assignment.

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS is_bus_leader BOOLEAN NOT NULL DEFAULT false;

-- A reservation that moves to another bus must not keep a leader role.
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

-- The lookup RPC gained a new column, so it must be recreated rather than replaced.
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
