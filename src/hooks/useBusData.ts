import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Bus, PublicReservation } from '../types/bus'

const POLL_INTERVAL_MS = 3_000
const BUS_SELECT = 'id, name, registration_number, display_name, accent_color, layout_matrix, is_active, created_at'

const errorMessage = (err: unknown) =>
  err instanceof Error ? err.message : 'Failed to load bus data.'

export function useBusData() {
  const [buses, setBuses] = useState<Bus[]>([])
  const [reservations, setReservations] = useState<PublicReservation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const applyData = useCallback(async () => {
    const { data: busRows, error: busesError } = await supabase
      .from('buses')
      .select(BUS_SELECT)
      .eq('is_active', true)
      .order('name', { ascending: true })

    if (busesError) throw busesError

    const nextBuses = (busRows ?? []) as Bus[]
    const busIds = nextBuses.map((bus) => bus.id)

    let nextReservations: PublicReservation[] = []

    if (busIds.length > 0) {
      const { data: reservationRows, error: reservationsError } = await supabase
        .from('public_reservations')
        .select('*')
        .in('bus_id', busIds)

      if (reservationsError) throw reservationsError
      nextReservations = (reservationRows ?? []) as PublicReservation[]
    }

    setBuses(nextBuses)
    setReservations(nextReservations)
  }, [])

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(null)

    try {
      await applyData()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [applyData])

  useEffect(() => {
    let cancelled = false

    const initialize = async () => {
      try {
        await applyData()
        if (!cancelled) setError(null)
      } catch (err) {
        if (!cancelled) setError(errorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void initialize()

    const poll = () => {
      if (document.visibilityState !== 'visible') return
      void applyData()
        .then(() => setError(null))
        .catch((err) => setError(errorMessage(err)))
    }

    const refetchWhenVisible = () => {
      if (document.visibilityState === 'visible') void refetch()
    }

    const handleFocus = () => {
      refetchWhenVisible()
    }

    const handleVisibilityChange = () => {
      refetchWhenVisible()
    }

    const channel = supabase
      .channel('public_seat_updates')
      .on('broadcast', { event: 'seat_changed' }, () => {
        void refetch()
      })
      .subscribe()

    const interval = window.setInterval(poll, POLL_INTERVAL_MS)
    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      cancelled = true
      window.clearInterval(interval)
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      void supabase.removeChannel(channel)
    }
  }, [applyData, refetch])

  return { buses, reservations, loading, error, refetch }
}
