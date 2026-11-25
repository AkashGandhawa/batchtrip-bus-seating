import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { Bus, Reservation } from '../types/bus'

export function useBusData() {
  const [buses, setBuses] = useState<Bus[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const activeBusIdsRef = useRef<Set<string>>(new Set())

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(null)

    try {
      const { data: busRows, error: busesError } = await supabase
        .from('buses')
        .select('*')
        .eq('is_active', true)
        .order('name', { ascending: true })

      if (busesError) throw busesError

      const nextBuses = (busRows ?? []) as Bus[]
      const busIds = nextBuses.map((bus) => bus.id)
      activeBusIdsRef.current = new Set(busIds)

      let nextReservations: Reservation[] = []

      if (busIds.length > 0) {
        const { data: reservationRows, error: reservationsError } = await supabase
          .from('reservations')
          .select('*')
          .in('bus_id', busIds)

        if (reservationsError) throw reservationsError
        nextReservations = (reservationRows ?? []) as Reservation[]
      }

      setBuses(nextBuses)
      setReservations(nextReservations)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load bus data.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    let channel: RealtimeChannel | null = null

    const initialize = async () => {
      await refetch()
      if (cancelled) return

      channel = supabase
        .channel('public:reservations')
        .on<Reservation>(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'reservations' },
          (payload) => {
            const inserted = payload.new
            if (!activeBusIdsRef.current.has(inserted.bus_id)) return
            setReservations((current) =>
              current.some((item) => item.id === inserted.id)
                ? current
                : [...current, inserted],
            )
          },
        )
        .on<Reservation>(
          'postgres_changes',
          { event: 'DELETE', schema: 'public', table: 'reservations' },
          (payload) => {
            const deletedId = payload.old.id
            if (!deletedId) return
            setReservations((current) => current.filter((item) => item.id !== deletedId))
          },
        )
        .subscribe()
    }

    void initialize()

    return () => {
      cancelled = true
      if (channel) void supabase.removeChannel(channel)
    }
  }, [refetch])

  return { buses, reservations, loading, error, refetch }
}
