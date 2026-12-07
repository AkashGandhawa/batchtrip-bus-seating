import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { BookingSettings, Bus, PublicReservation } from '../types/bus'

const POLL_INTERVAL_MS = 3_000
const BUS_SELECT =
  'id, name, registration_number, display_name, accent_color, layout_matrix, is_active, opens_at, open_timezone, created_at'
const DEFAULT_BOOKING_SETTINGS: BookingSettings = {
  id: 1,
  group_min_seats: 2,
  group_max_seats: null,
  lock_full_buses: true,
  hide_seats_in_report: true,
}

const errorMessage = (err: unknown) =>
  err instanceof Error ? err.message : 'Failed to load bus data.'

export function useBusData({ pauseRefresh = false }: { pauseRefresh?: boolean } = {}) {
  const [buses, setBuses] = useState<Bus[]>([])
  const [reservations, setReservations] = useState<PublicReservation[]>([])
  const [bookingSettings, setBookingSettings] = useState<BookingSettings>(
    DEFAULT_BOOKING_SETTINGS,
  )
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const pauseRefreshRef = useRef(pauseRefresh)
  const pendingRefreshRef = useRef(false)

  useEffect(() => {
    pauseRefreshRef.current = pauseRefresh
  }, [pauseRefresh])

  const applyData = useCallback(async () => {
    const [busResult, settingsResult] = await Promise.all([
      supabase
        .from('buses')
        .select(BUS_SELECT)
        .eq('is_active', true)
        .order('name', { ascending: true }),
      supabase
        .from('booking_settings')
        .select('id, group_min_seats, group_max_seats, lock_full_buses, hide_seats_in_report')
        .eq('id', 1)
        .maybeSingle(),
    ])

    if (busResult.error) throw busResult.error
    if (settingsResult.error) throw settingsResult.error

    const nextBuses = (busResult.data ?? []) as Bus[]
    const busIds = nextBuses.map((bus) => bus.id)

    let nextReservations: PublicReservation[] = []
    if (busIds.length > 0) {
      const { data: reservationRows, error: reservationsError } = await supabase
        .from('public_reservations')
        .select('id, bus_id, seat_code, student_name, booking_group_id, booking_type, is_bus_leader, created_at')
        .in('bus_id', busIds)

      if (reservationsError) throw reservationsError
      nextReservations = (reservationRows ?? []) as PublicReservation[]
    }

    const nextSettings = (settingsResult.data as Partial<BookingSettings> | null) ?? DEFAULT_BOOKING_SETTINGS
    setBuses(nextBuses)
    setReservations(nextReservations)
    const minSeats = Math.max(2, Math.min(10, Math.trunc(nextSettings.group_min_seats ?? 2)))
    const maxSeats =
      typeof nextSettings.group_max_seats === 'number' && nextSettings.group_max_seats >= minSeats
        ? Math.trunc(nextSettings.group_max_seats)
        : null
    setBookingSettings({
      id: 1,
      group_min_seats: minSeats,
      group_max_seats: maxSeats,
      lock_full_buses: nextSettings.lock_full_buses ?? true,
      hide_seats_in_report: nextSettings.hide_seats_in_report ?? true,
    })
  }, [])

  const runRefresh = useCallback(
    async (showLoading: boolean) => {
      if (showLoading) setLoading(true)
      setError(null)
      try {
        await applyData()
      } catch (err) {
        setError(errorMessage(err))
      } finally {
        if (showLoading) setLoading(false)
      }
    },
    [applyData],
  )

  const refetch = useCallback(async () => {
    pendingRefreshRef.current = false
    // Manual / post-conflict refetch must stay silent: flipping `loading` here
    // unmounted the whole booking form and wiped every typed passenger detail.
    await runRefresh(false)
  }, [runRefresh])

  useEffect(() => {
    if (pauseRefresh) return
    if (!pendingRefreshRef.current) return
    pendingRefreshRef.current = false
    void runRefresh(true)
  }, [pauseRefresh, runRefresh])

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
      if (pauseRefreshRef.current) {
        pendingRefreshRef.current = true
        return
      }
      void applyData()
        .then(() => setError(null))
        .catch((err) => setError(errorMessage(err)))
    }

    const refetchWhenVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (pauseRefreshRef.current) {
        pendingRefreshRef.current = true
        return
      }
      void runRefresh(false)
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
        if (pauseRefreshRef.current) {
          pendingRefreshRef.current = true
          return
        }
        void runRefresh(false)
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
  }, [applyData, runRefresh])

  return { buses, reservations, bookingSettings, loading, error, refetch }
}
