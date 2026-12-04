import { useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  BusFront,
  CheckCircle2,
  Crown,
  Download,
  Loader2,
  Search,
  Shield,
  Ticket,
  X,
} from 'lucide-react'
import AdminPanel from './components/AdminPanel'
import BookingPanel from './components/BookingPanel'
import BusSeatMap from './components/BusSeatMap'
import PolicyModal from './components/PolicyModal'
import type { PolicyKind } from './components/PolicyModal'
import { useBusData } from './hooks/useBusData'

import { getBusColorThemeForBus } from './lib/busColors'
import { getBookableSeatCount, isSeatCodeDisabled } from './lib/seatLayout'
import {
  downloadReceipt,
  EXPRESSWAY_SAFETY_NOTICE,
} from './lib/receiptGenerator'
import { supabase } from './lib/supabase'
import type { BookingType, Bus, PublicReservation } from './types/bus'

type BookingMode = BookingType
type Route = '/' | '/admin'
type LookupSeat = PublicReservation & { student_id?: string }

const routeForPath = (pathname: string): Route =>
  pathname.replace(/\/+$/, '') === '/admin' ? '/admin' : '/'

export default function App() {
  const [bookingDraftDirty, setBookingDraftDirty] = useState(false)
  const [activeBusId, setActiveBusId] = useState<string | null>(null)
  const [bookingMode, setBookingMode] = useState<BookingMode>('single')
  const [selectedSeats, setSelectedSeats] = useState<string[]>([])
  const [seatConflictSeats, setSeatConflictSeats] = useState<string[]>([])
  const [lookupOpen, setLookupOpen] = useState(false)
  const [lookupId, setLookupId] = useState('')
  const [lookupResult, setLookupResult] = useState<LookupSeat | null>(null)
  const [lookupRows, setLookupRows] = useState<LookupSeat[]>([])
  const [lookupGroup, setLookupGroup] = useState<PublicReservation[]>([])
  const [lookupLoading, setLookupLoading] = useState(false)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [receiptId, setReceiptId] = useState('')
  const [receiptLoading, setReceiptLoading] = useState(false)
  const [receiptError, setReceiptError] = useState<string | null>(null)
  const [policy, setPolicy] = useState<PolicyKind | null>(null)
  const [route, setRoute] = useState<Route>(() =>
    routeForPath(window.location.pathname),
  )
  const [session, setSession] = useState<Session | null>(null)
  const hasUnsavedDraft = selectedSeats.length > 0 || bookingDraftDirty
  const { buses, reservations, bookingSettings, loading, error, refetch } = useBusData({
    pauseRefresh: hasUnsavedDraft,
  })

  useEffect(() => {
    let active = true

    void supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    const handlePopState = () => setRoute(routeForPath(window.location.pathname))
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    if (!hasUnsavedDraft) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsavedDraft])

  const confirmDiscardDraft = () =>
    !hasUnsavedDraft ||
    window.confirm('You have unsaved booking details. Leave this page and discard them?')

  const navigate = (nextRoute: Route) => {
    if (nextRoute === route) return
    if (!confirmDiscardDraft()) return
    if (window.location.pathname !== nextRoute) {
      window.history.pushState({}, '', nextRoute)
    }
    setRoute(nextRoute)
  }

  const activeBus: Bus | null =
    buses.find((bus) => bus.id === activeBusId) ?? buses[0] ?? null

  useEffect(() => {
    if (buses.length === 0) {
      if (activeBusId !== null) setActiveBusId(null)
      return
    }
    if (!activeBusId || !buses.some((bus) => bus.id === activeBusId)) {
      setActiveBusId(buses[0].id)
    }
  }, [buses, activeBusId])

  const seatTotals = useMemo(() => {
    const totals = new Map<string, number>()
    for (const bus of buses) {
      totals.set(bus.id, getBookableSeatCount(bus))
    }
    return totals
  }, [buses])

  const bookedByBus = useMemo(() => {
    const map = new Map<string, Set<string>>()
    for (const reservation of reservations) {
      if (isSeatCodeDisabled(buses.find((bus) => bus.id === reservation.bus_id)?.layout_matrix ?? [], reservation.seat_code)) {
        continue
      }
      const seats = map.get(reservation.bus_id) ?? new Set<string>()
      seats.add(reservation.seat_code)
      map.set(reservation.bus_id, seats)
    }
    return map
  }, [reservations, buses])

  const bookedSeatsByCode = useMemo(() => {
    const seats: Record<string, PublicReservation> = {}
    for (const reservation of reservations) {
      if (activeBus && reservation.bus_id === activeBus.id) {
        seats[reservation.seat_code] = reservation
      }
    }
    return seats
  }, [reservations, activeBus])

  const activeBusLeaders = useMemo(
    () =>
      reservations
        .filter(
          (reservation) =>
            activeBus &&
            reservation.bus_id === activeBus.id &&
            reservation.is_bus_leader === true,
        )
        .sort((a, b) =>
          a.seat_code.localeCompare(b.seat_code, undefined, { numeric: true }),
        ),
    [reservations, activeBus],
  )

  const stolenSeats = useMemo(
    () => selectedSeats.filter((seat) => Boolean(bookedSeatsByCode[seat])),
    [selectedSeats, bookedSeatsByCode],
  )

  const disabledSelectedSeats = useMemo(
    () =>
      selectedSeats.filter((seat) =>
        activeBus ? isSeatCodeDisabled(activeBus.layout_matrix, seat) : false,
      ),
    [selectedSeats, activeBus],
  )

  useEffect(() => {
    if (stolenSeats.length === 0) return
    setSeatConflictSeats((prev) => Array.from(new Set([...prev, ...stolenSeats])))
    // Remove ONLY the seats that were taken. BookingPanel keeps the matching
    // passenger slot (name + index) and just clears its seatCode.
    setSelectedSeats((prev) => {
      const next = prev.filter((seat) => !stolenSeats.includes(seat))
      return next.length === prev.length ? prev : next
    })
  }, [stolenSeats])

  useEffect(() => {
    // Forget a recorded conflict once the seat is free again, so it can be
    // picked normally instead of being blocked forever.
    setSeatConflictSeats((prev) => {
      const next = prev.filter((seat) => Boolean(bookedSeatsByCode[seat]))
      return next.length === prev.length ? prev : next
    })
  }, [bookedSeatsByCode])

  useEffect(() => {
    if (disabledSelectedSeats.length === 0) return
    setSelectedSeats((current) =>
      current.filter((seat) =>
        activeBus ? !isSeatCodeDisabled(activeBus.layout_matrix, seat) : true,
      ),
    )
  }, [disabledSelectedSeats, activeBus])

  const normalizedLookupId = lookupId.trim().toUpperCase()

  const updateLookupId = (value: string) => {
    const next = value.trim().toUpperCase()
    setLookupId(next)
    setLookupResult(null)
    setLookupRows([])
    setLookupGroup([])
    setLookupError(null)
    setLookupLoading(Boolean(next))
  }

  useEffect(() => {
    if (!normalizedLookupId) return

    let cancelled = false
    const timer = window.setTimeout(async () => {
      const { data, error } = await supabase.rpc('lookup_booking_by_index', {
        p_student_id: normalizedLookupId,
      })

      if (cancelled) return

      if (error) {
        setLookupError(error.message)
        setLookupLoading(false)
        return
      }

      const rows = (data ?? []) as LookupSeat[]
      const match = rows.find((row) => row.student_id === normalizedLookupId) ?? rows[0]
      if (!match) {
        setLookupLoading(false)
        return
      }

      setLookupRows(rows)
      setLookupResult(match)

      const { data: groupRows, error: groupError } = await supabase
        .from('public_reservations')
        .select('id, bus_id, seat_code, student_name, booking_group_id, booking_type, is_bus_leader, created_at')
        .eq('booking_group_id', match.booking_group_id)

      if (cancelled) return
      if (groupError) setLookupError(groupError.message)
      else setLookupGroup((groupRows ?? []) as PublicReservation[])
      setLookupLoading(false)
    }, 250)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [normalizedLookupId])

  const lookupBus = lookupResult
    ? buses.find((bus) => bus.id === lookupResult.bus_id)
    : undefined
  const lookupSeats: LookupSeat[] =
    lookupGroup.length > 0
      ? lookupGroup.map((seat) => ({
          ...seat,
          student_id: lookupRows.find((row) => row.id === seat.id)?.student_id,
        }))
      : lookupRows
  const lookupBookingType =
    lookupSeats[0]?.booking_type ?? (lookupSeats.length > 1 ? 'couple' : 'single')

  const clearSelection = () => {
    setSeatConflictSeats([])
    setSelectedSeats([])
  }

  const handleSelectSeats = (nextSeats: string[]) => {
    // A booked seat can never remain or enter the selection.
    setSelectedSeats(nextSeats.filter((seat) => !bookedSeatsByCode[seat]))
  }

  const handleBookingSuccess = () => {
    setSeatConflictSeats([])
    setSelectedSeats([])
    void refetch()
  }

  const handleDownloadMyReceipt = async () => {
    const id = receiptId.trim().toUpperCase()
    if (!id) return
    setReceiptLoading(true)
    setReceiptError(null)
    try {
      const { data, error } = await supabase.rpc('lookup_booking_by_index', {
        p_student_id: id,
      })
      if (error) throw error
      const rows = (data ?? []) as LookupSeat[]
      const match = rows.find((row) => row.student_id === id) ?? rows[0]
      if (!match) {
        setReceiptError(`No active booking found for ${id}.`)
        return
      }
      const { data: groupRows, error: groupError } = await supabase
        .from('public_reservations')
        .select('id, bus_id, seat_code, student_name, booking_group_id, booking_type, is_bus_leader, created_at')
        .eq('booking_group_id', match.booking_group_id)
      if (groupError) throw groupError
      const seats = ((groupRows ?? []) as PublicReservation[]).map((seat) => ({
        ...seat,
        student_id: rows.find((row) => row.id === seat.id)?.student_id,
      }))
      const mySeat = seats.find((seat) => seat.student_id === id) ?? match
      const bus = buses.find((b) => b.id === mySeat.bus_id)
      const bookingType = mySeat.booking_type ?? (seats.length > 1 ? 'couple' : 'single')
      downloadReceipt({
        busName: bus?.name ?? 'Unknown bus',
        registrationNumber: bus?.registration_number,
        busAccentHex: bus?.accent_color,
        bookingType: bookingType === 'group' ? 'Group' : bookingType === 'couple' ? 'Couple' : 'Single',
        bookingGroupId: mySeat.booking_group_id,
        seats: [
          {
            seatCode: mySeat.seat_code,
            studentName: mySeat.student_name,
            studentId: id,
            isBusLeader: mySeat.is_bus_leader === true,
          },
        ],
        bookedAt: mySeat.created_at,
      })
    } catch (e) {
      setReceiptError(e instanceof Error ? e.message : 'Failed to download receipt.')
    } finally {
      setReceiptLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-2">
              <BusFront className="h-6 w-6 text-teal-400" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-100 sm:text-lg">
                Hanthana Batch Trip · Bus Seat Picker
              </h1>
              <p className="text-xs text-slate-500">
                Pick your bus, choose a seat, and reserve instantly.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLookupOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-teal-500/40 bg-teal-500/10 px-3 py-2 text-xs font-medium text-teal-300 transition hover:bg-teal-500/20"
            >
              <Search className="h-4 w-4" />
              <span className="hidden sm:inline">My Booking / Check Seat</span>
              <span className="sm:hidden">Check Seat</span>
            </button>
            <button
              type="button"
              onClick={() => setReceiptOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-teal-500/40 hover:text-teal-300"
            >
              <Ticket className="h-4 w-4" />
              <span className="hidden sm:inline">Download My Receipt</span>
              <span className="sm:hidden">My Receipt</span>
            </button>
            {session && (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-400 transition hover:border-teal-500/40 hover:text-teal-300"
              >
                <Shield className="h-4 w-4" />
                Admin
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {loading ? (
          <div className="flex min-h-[60vh] items-center justify-center gap-3 text-sm text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin text-teal-400" />
            Loading buses and seats…
          </div>
        ) : error && buses.length === 0 ? (
          <div
            role="alert"
            className="mx-auto max-w-lg rounded-xl border border-rose-900/60 bg-rose-950/40 p-5 text-sm text-rose-200"
          >
            <p>Could not load seat data: {error}</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="mt-3 rounded-lg border border-rose-800 px-3 py-1.5 text-xs hover:bg-rose-900/30"
            >
              Retry
            </button>
          </div>
        ) : !activeBus ? (
          <div className="flex min-h-[60vh] items-center justify-center text-sm text-slate-400">
            No active buses are available right now.
          </div>
        ) : (
          <>
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-amber-800/50 bg-amber-950/30 px-4 py-3 text-xs text-amber-200"
              >
                Live seat updates are temporarily unavailable: {error}
              </div>
            )}
            <section className="mb-6">
              <div className="mb-3 flex flex-wrap items-center justify-start gap-3">
                <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Select a bus
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-500">
                    {buses.length} active {buses.length === 1 ? 'bus' : 'buses'}
                  </span>
                  <span
                    title="Total active seat bookings across all buses"
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-xs font-medium text-slate-300"
                  >
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                    {reservations.length} total{' '}
                    {reservations.length === 1 ? 'booking' : 'bookings'}
                  </span>
                  <span
                    title="Seat availability updates automatically in real time"
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300"
                  >
                    <span aria-hidden="true" className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                    </span>
                    Live
                  </span>
                </div>
              </div>
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
                {buses.map((bus, index) => {
                  const total = seatTotals.get(bus.id) ?? 0
                  const bookedCount = bookedByBus.get(bus.id)?.size ?? 0
                  const available = Math.max(total - bookedCount, 0)
                  const isActive = bus.id === activeBus.id
                  const accent = getBusColorThemeForBus(bus, index)

                  return (
                    <button
                      key={bus.id}
                      type="button"
                      onClick={() => {
                        if (bus.id === activeBus.id) return
                        if (
                          hasUnsavedDraft &&
                          !window.confirm(
                            'You have unsaved booking details. Switch buses and discard them?',
                          )
                        ) {
                          return
                        }
                        setActiveBusId(bus.id)
                        clearSelection()
                        setBookingDraftDirty(false)
                      }}
                      style={isActive ? accent.selectedCardStyle : undefined}
                      className={`relative min-w-36 shrink-0 overflow-hidden rounded-xl border px-4 py-3 text-left transition ${
                        isActive
                          ? `${accent.selectedCardClass} shadow-lg`
                          : 'border-slate-800 bg-slate-900 hover:border-slate-700 hover:bg-slate-900/70'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        style={accent.topBarStyle}
                        className={`absolute inset-x-0 top-0 h-1 w-full rounded-t ${accent.barClass}`}
                      />
                      <span
                        style={isActive ? accent.selectedTitleStyle : undefined}
                        className={`flex items-center gap-2 text-sm font-semibold ${
                          isActive ? accent.selectedTextClass : 'text-slate-200'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          style={accent.dotStyle}
                          className={`h-2 w-2 shrink-0 rounded-full ${accent.dotClass}`}
                        />
                        <span className="truncate">{bus.name}</span>
                      </span>
                      <span className="mt-1 block truncate text-xs text-slate-400">
                        {bus.registration_number?.trim() || 'Registration pending'}
                      </span>
                      <span className="mt-2 block text-sm font-semibold text-slate-200 tabular-nums sm:text-base">
                        <span className="font-bold text-white">{available}</span> / {total} available
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>

            <section className="mb-6 flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                Booking mode
              </span>
              <div className="inline-flex flex-wrap rounded-xl border border-slate-800 bg-slate-900 p-1">
                {(['single', 'couple', 'group'] as const).map((mode) => {
                  const availableBusSeats = activeBus
                    ? Math.max((seatTotals.get(activeBus.id) ?? 0) - (bookedByBus.get(activeBus.id)?.size ?? 0), 0)
                    : 0
                  const groupMax = bookingSettings.group_max_seats
                    ? Math.min(bookingSettings.group_max_seats, availableBusSeats)
                    : availableBusSeats
                  const groupLabel =
                    bookingSettings.group_max_seats === null
                      ? `Group (3+ Seats)`
                      : `Group (3–${Math.max(3, groupMax)} Seats)`
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setBookingMode(mode)
                        clearSelection()
                      }}
                      className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
                        bookingMode === mode
                          ? 'bg-teal-500 text-slate-950'
                          : 'text-slate-400 hover:text-teal-300'
                      }`}
                    >
                      {mode === 'single'
                        ? 'Single (1 Seat)'
                        : mode === 'couple'
                          ? 'Couple (2 Adjacent Seats)'
                          : groupLabel}
                    </button>
                  )
                })}
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
              <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-200">
                    {activeBus.name} · Seat map
                  </h2>
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-xs text-slate-500">
                      {selectedSeats.length > 0
                        ? `Selected: ${selectedSeats.join(', ')}`
                        : 'Tap a seat to begin'}
                    </span>
                    {hasUnsavedDraft && (
                      <span className="text-[11px] text-amber-300/90">
                        Live refresh paused while filling details
                      </span>
                    )}
                  </div>
                </div>
                {activeBusLeaders.length > 0 && (
                  <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wide text-amber-300">
                      <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                      {activeBusLeaders.length === 1 ? 'Bus Leader' : 'Bus Leaders'}
                    </span>
                    {activeBusLeaders.map((leader, index) => (
                      <span key={leader.id} className="inline-flex items-center gap-2">
                        {index > 0 && (
                          <span aria-hidden="true" className="text-amber-400/40">
                            •
                          </span>
                        )}
                        <span className="font-medium text-amber-100">
                          {leader.student_name}
                        </span>
                        <span className="rounded bg-amber-400/15 px-1.5 py-0.5 font-semibold text-amber-200">
                          Seat {leader.seat_code}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
                <BusSeatMap
                  bus={activeBus}
                  bookedSeatsByCode={bookedSeatsByCode}
                  bookingMode={bookingMode}
                  selectedSeats={selectedSeats}
                  onSelectSeats={handleSelectSeats}
                  groupMaxSeats={
                    bookingMode === 'group'
                      ? Math.max(
                          3,
                          bookingSettings.group_max_seats
                            ? Math.min(
                                bookingSettings.group_max_seats,
                                Math.max(
                                  (seatTotals.get(activeBus.id) ?? 0) -
                                    (bookedByBus.get(activeBus.id)?.size ?? 0),
                                  0,
                                ),
                              )
                            : Math.max(
                                (seatTotals.get(activeBus.id) ?? 0) -
                                  (bookedByBus.get(activeBus.id)?.size ?? 0),
                                0,
                              ),
                        )
                      : undefined
                  }
                />
              </section>

              <BookingPanel
                selectedBus={activeBus}
                bookingMode={bookingMode}
                selectedSeats={selectedSeats}
                stolenSeats={seatConflictSeats}
                onClearSelection={() => {
                  clearSelection()
                  setBookingDraftDirty(false)
                }}
                onBookingSuccess={() => {
                  handleBookingSuccess()
                  setBookingDraftDirty(false)
                }}
                onRefetch={refetch}
                onDraftDirtyChange={setBookingDraftDirty}
                bookingSettings={bookingSettings}
                availableSeats={Math.max(
                  (seatTotals.get(activeBus.id) ?? 0) - (bookedByBus.get(activeBus.id)?.size ?? 0),
                  0,
                )}
              />
            </div>
          </>
        )}
      </main>

      <footer className="border-t border-slate-800 bg-slate-950/85">
        <div className="mx-auto flex max-w-7xl flex flex-wrap items-center justify-start gap-x-3 gap-y-1.5 px-4 py-5 sm:px-6 lg:px-8">
          <p className="max-w-2xl text-[11px] leading-relaxed text-slate-500">
            Seats are allocated for the entire round-trip journey. Check the platform
            before departure for final bus assignments.
          </p>
          <div className="flex shrink-0 items-center gap-3 text-[11px]">
            <button
              type="button"
              onClick={() => setPolicy('privacy')}
              className="cursor-pointer font-medium text-slate-400 underline-offset-4 transition-colors hover:text-teal-400 hover:underline"
            >
              Privacy Notice
            </button>
            <span aria-hidden="true" className="text-slate-700">
              ·
            </span>
            <button
              type="button"
              onClick={() => setPolicy('terms')}
              className="cursor-pointer font-medium text-slate-400 underline-offset-4 transition-colors hover:text-teal-400 hover:underline"
            >
              Terms of Use
            </button>
          </div>
        </div>
      </footer>

      {receiptOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/80 px-4 pt-24 backdrop-blur-sm"
          onClick={() => setReceiptOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Download my receipt"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60"
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100">Download My Receipt</h2>
                <p className="mt-1 text-xs text-slate-500">Enter your index number to download your own individual receipt. No other students' index numbers are shown.</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setReceiptOpen(false)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-800 hover:text-slate-200"><X className="h-4 w-4" /></button>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs text-slate-400">Index Number</span>
              <input type="text" value={receiptId} onChange={(e) => { setReceiptId(e.target.value.trim().toUpperCase()); setReceiptError(null) }} placeholder="e.g. 240000X" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-medium uppercase tracking-wide text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none" />
            </label>
            {receiptError && <div role="alert" className="mt-3 rounded-lg border border-rose-900/60 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">{receiptError}</div>}
            <button type="button" disabled={receiptLoading || !receiptId.trim()} onClick={() => void handleDownloadMyReceipt()} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-60">
              {receiptLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {receiptLoading ? 'Preparing…' : 'Download My Receipt'}
            </button>
          </div>
        </div>
      )}

      {lookupOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
          onClick={() => setLookupOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Check your booking"
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl shadow-black/60"
          >
            <div className="shrink-0 border-b border-slate-800/80 px-6 pb-4 pt-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">
                    Check your booking
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Enter the index number you used when reserving.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setLookupOpen(false)}
                  className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <label className="mt-4 block">
                <span className="mb-1 block text-xs text-slate-400">Index Number</span>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={lookupId}
                    onChange={(event) => updateLookupId(event.target.value)}
                    placeholder="e.g. 240000X"
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm font-medium uppercase tracking-wide text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                  />
                </div>
              </label>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-4 pl-6 pr-5">
              {!normalizedLookupId ? (
                <p className="rounded-lg border border-dashed border-slate-700 px-3 py-4 text-center text-xs text-slate-500">
                  Your booking details will appear here.
                </p>
              ) : lookupLoading ? (
                <p className="flex items-center justify-center gap-2 rounded-lg border border-slate-700 px-3 py-4 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-teal-400" />
                  Checking exact index number…
                </p>
              ) : lookupError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-900/60 bg-rose-950/40 px-3 py-3 text-xs text-rose-200"
                >
                  Could not check this index number: {lookupError}
                </div>
              ) : lookupResult ? (
                <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-4">
                  <div className="flex items-center gap-2 text-teal-300">
                    <CheckCircle2 className="h-4 w-4" />
                    <span className="text-xs font-semibold">Booking found</span>
                  </div>
                  <p className="mt-3 text-xs text-slate-400">
                    Bus:{' '}
                    <span className="font-medium text-slate-100">
                      {lookupBus?.name ?? 'Unknown bus'}
                    </span>
                  </p>
                  {lookupBus?.registration_number && (
                    <p className="mt-1 text-xs text-slate-400">
                      Registration:{' '}
                      <span className="text-slate-100">
                        {lookupBus.registration_number}
                      </span>
                    </p>
                  )}
                  <div className="mt-2 space-y-2">
                    {lookupSeats.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2"
                      >
                        <p className="text-xs text-slate-400">
                          {lookupBookingType === 'single' ? '' : `${lookupBookingType[0].toUpperCase()}${lookupBookingType.slice(1)} · `}
                          Seat:{' '}
                          <span className="font-semibold text-teal-300">
                            {item.seat_code}
                          </span>
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          Student:{' '}
                          <span className="text-slate-100">{item.student_name}</span>
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          Index:{' '}
                          <span className="text-slate-100">
                            {item.student_id ?? 'Not available'}
                          </span>
                        </p>
                        {item.is_bus_leader === true && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-400/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200">
                            <Crown className="h-3 w-3" aria-hidden="true" />
                            Bus Leader
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  <div
                    role="note"
                    className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-left text-[11px] leading-relaxed text-amber-200"
                  >
                    <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                    <span>{EXPRESSWAY_SAFETY_NOTICE}</span>
                  </div>
                </div>
              ) : (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-900/60 bg-rose-950/40 px-3 py-3 text-xs text-rose-200"
                >
                  No active booking found for {normalizedLookupId}.
                </div>
              )}
            </div>

            {lookupResult && (
              <div className="shrink-0 border-t border-slate-800/80 px-6 pb-4 pt-3">
                <button
                  type="button"
                  onClick={() =>
                    downloadReceipt({
                      busName: lookupBus?.name ?? 'Unknown bus',
                      registrationNumber: lookupBus?.registration_number,
                      busAccentHex: lookupBus?.accent_color,
                      bookingType:
                        lookupBookingType === 'group'
                          ? 'Group'
                          : lookupBookingType === 'couple'
                            ? 'Couple'
                            : 'Single',
                      seats: lookupSeats.map((item) => ({
                        seatCode: item.seat_code,
                        studentName: item.student_name,
                        studentId: item.student_id ?? normalizedLookupId,
                        isBusLeader: item.is_bus_leader === true,
                      })),
                      bookedAt: lookupResult.created_at,
                    })
                  }
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-teal-500/40 bg-teal-500/10 px-3 py-2.5 text-xs font-semibold text-teal-300 transition hover:bg-teal-500/20"
                >
                  <Download className="h-4 w-4" />
                  {lookupBookingType === 'group'
                    ? 'Download Group Receipt'
                    : 'Download Receipt'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {route === '/admin' && (
        <AdminPanel
          onClose={() => navigate('/')}
          buses={buses}
          onRefresh={refetch}
        />
      )}

      <PolicyModal
        policy={policy}
        onClose={() => setPolicy(null)}
        onSelect={setPolicy}
      />
    </div>
  )
}
