import { useMemo, useState } from 'react'
import {
  BusFront,
  CheckCircle2,
  Loader2,
  Search,
  Shield,
  X,
} from 'lucide-react'
import AdminPanel from './components/AdminPanel'
import BookingPanel from './components/BookingPanel'
import BusSeatMap from './components/BusSeatMap'
import { useBusData } from './hooks/useBusData'
import type { Bus, Reservation } from './types/bus'

type BookingMode = 'single' | 'couple'

export default function App() {
  const { buses, reservations, loading, error, refetch } = useBusData()
  const [activeBusId, setActiveBusId] = useState<string | null>(null)
  const [bookingMode, setBookingMode] = useState<BookingMode>('single')
  const [selectedSeats, setSelectedSeats] = useState<string[]>([])
  const [lookupOpen, setLookupOpen] = useState(false)
  const [lookupId, setLookupId] = useState('')
  const [adminOpen, setAdminOpen] = useState(false)

  const activeBus: Bus | null =
    buses.find((bus) => bus.id === activeBusId) ?? buses[0] ?? null

  const seatTotals = useMemo(() => {
    const totals = new Map<string, number>()
    for (const bus of buses) {
      let count = 0
      for (const row of bus.layout_matrix) {
        for (const cell of row) {
          if (cell.type === 'seat' && cell.seatCode) count += 1
        }
      }
      totals.set(bus.id, count)
    }
    return totals
  }, [buses])

  const bookedByBus = useMemo(() => {
    const map = new Map<string, Set<string>>()
    for (const reservation of reservations) {
      const seats = map.get(reservation.bus_id) ?? new Set<string>()
      seats.add(reservation.seat_code)
      map.set(reservation.bus_id, seats)
    }
    return map
  }, [reservations])

  const bookedSeatsByCode = useMemo(() => {
    const seats: Record<string, Reservation> = {}
    for (const reservation of reservations) {
      if (activeBus && reservation.bus_id === activeBus.id) {
        seats[reservation.seat_code] = reservation
      }
    }
    return seats
  }, [reservations, activeBus])

  const normalizedLookupId = lookupId.trim().toUpperCase()
  const lookupMatch = normalizedLookupId
    ? reservations.find((item) => item.student_id === normalizedLookupId)
    : undefined
  const lookupBus = lookupMatch
    ? buses.find((bus) => bus.id === lookupMatch.bus_id)
    : undefined

  const clearSelection = () => setSelectedSeats([])

  const handleBookingSuccess = () => {
    setSelectedSeats([])
    void refetch()
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-2">
              <BusFront className="h-6 w-6 text-teal-400" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-100 sm:text-lg">
                Batch Trip · Bus Seat Reservation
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
              onClick={() => setAdminOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-400 transition hover:border-teal-500/40 hover:text-teal-300"
            >
              <Shield className="h-4 w-4" />
              Admin
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {loading ? (
          <div className="flex min-h-[60vh] items-center justify-center gap-3 text-sm text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin text-teal-400" />
            Loading buses and seats…
          </div>
        ) : error ? (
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
            <section className="mb-6">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Select a bus
                </h2>
                <span className="text-xs text-slate-500">
                  {buses.length} active {buses.length === 1 ? 'bus' : 'buses'}
                </span>
              </div>
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
                {buses.map((bus) => {
                  const total = seatTotals.get(bus.id) ?? 0
                  const bookedCount = bookedByBus.get(bus.id)?.size ?? 0
                  const available = Math.max(total - bookedCount, 0)
                  const isActive = bus.id === activeBus.id

                  return (
                    <button
                      key={bus.id}
                      type="button"
                      onClick={() => {
                        setActiveBusId(bus.id)
                        clearSelection()
                      }}
                      className={`min-w-36 shrink-0 rounded-xl border px-4 py-3 text-left transition ${
                        isActive
                          ? 'border-teal-500/60 bg-teal-500/10 shadow-lg shadow-teal-500/10'
                          : 'border-slate-800 bg-slate-900 hover:border-slate-700 hover:bg-slate-900/70'
                      }`}
                    >
                      <span
                        className={`block text-sm font-semibold ${
                          isActive ? 'text-teal-300' : 'text-slate-200'
                        }`}
                      >
                        {bus.name}
                      </span>
                      <span className="mt-1 block text-[11px] text-slate-500">
                        {available} / {total} available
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
                {(['single', 'couple'] as const).map((mode) => (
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
                    {mode === 'single' ? 'Single (1 Seat)' : 'Couple (2 Adjacent Seats)'}
                  </button>
                ))}
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
              <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-200">
                    {activeBus.name} · Seat map
                  </h2>
                  <span className="text-xs text-slate-500">
                    {selectedSeats.length > 0
                      ? `Selected: ${selectedSeats.join(', ')}`
                      : 'Tap a seat to begin'}
                  </span>
                </div>
                <BusSeatMap
                  bus={activeBus}
                  bookedSeatsByCode={bookedSeatsByCode}
                  bookingMode={bookingMode}
                  selectedSeats={selectedSeats}
                  onSelectSeats={setSelectedSeats}
                />
              </section>

              <BookingPanel
                selectedBus={activeBus}
                bookingMode={bookingMode}
                selectedSeats={selectedSeats}
                onClearSelection={clearSelection}
                onBookingSuccess={handleBookingSuccess}
              />
            </div>
          </>
        )}
      </main>

      {lookupOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/80 px-4 pt-24 backdrop-blur-sm"
          onClick={() => setLookupOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Check your booking"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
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

            <label className="block">
              <span className="mb-1 block text-xs text-slate-400">Index Number</span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={lookupId}
                  onChange={(event) =>
                    setLookupId(event.target.value.trim().toUpperCase())
                  }
                  placeholder="e.g. 240000X"
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm font-medium uppercase tracking-wide text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                />
              </div>
            </label>

            <div className="mt-5">
              {!normalizedLookupId ? (
                <p className="rounded-lg border border-dashed border-slate-700 px-3 py-4 text-center text-xs text-slate-500">
                  Your booking details will appear here.
                </p>
              ) : lookupMatch ? (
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
                  <p className="mt-1 text-xs text-slate-400">
                    Seat:{' '}
                    <span className="font-semibold text-teal-300">
                      {lookupMatch.seat_code}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Student:{' '}
                    <span className="text-slate-100">{lookupMatch.student_name}</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Index:{' '}
                    <span className="text-slate-100">{lookupMatch.student_id}</span>
                  </p>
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
          </div>
        </div>
      )}

      {adminOpen && (
        <AdminPanel
          onClose={() => setAdminOpen(false)}
          buses={buses}
          reservations={reservations}
          onRefresh={refetch}
        />
      )}
    </div>
  )
}
