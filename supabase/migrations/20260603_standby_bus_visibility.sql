-- Standby / hidden bus visibility guards.
-- Prevent hiding buses that already have active reservations, and notify clients on bus changes.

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
