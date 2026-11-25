import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  AlertCircle,
  Check,
  Download,
  Loader2,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import BookingTypeBadge from './BookingTypeBadge'
import BusSeatMap from './BusSeatMap'
import type { Bus, LayoutCell, Reservation } from '../types/bus'

type AdminPanelProps = {
  onClose: () => void
  buses: Bus[]
  reservations: Reservation[]
  onRefresh: () => Promise<void>
}

type Tab = 'reservations' | 'builder'
type CoachMode = 'standard' | 'luxury'
type TemplateId = 'front' | 'row' | 'rear' | 'back'

const seats = (count: number): LayoutCell[] =>
  Array.from({ length: count }, () => ({ type: 'seat' as const, colSpan: 1 }))

const TEMPLATES: Record<
  CoachMode,
  { id: TemplateId; label: string; cells: LayoutCell[] }[]
> = {
  standard: [
    {
      id: 'front',
      label: 'Front Cabin (2+3)',
      cells: [
        { type: 'door', colSpan: 2, label: 'Front Door' },
        { type: 'aisle', colSpan: 1 },
        { type: 'driver', colSpan: 3, label: 'Driver' },
      ],
    },
    {
      id: 'row',
      label: 'Standard 2+3 Row',
      cells: [
        ...seats(2),
        { type: 'aisle', colSpan: 1 },
        ...seats(3),
      ],
    },
    {
      id: 'rear',
      label: 'Rear Door + 3 Right',
      cells: [
        { type: 'door', colSpan: 2, label: 'Rear Door' },
        { type: 'aisle', colSpan: 1 },
        ...seats(3),
      ],
    },
    {
      id: 'back',
      label: '6-Seat Continuous Back Row',
      cells: seats(6),
    },
  ],
  luxury: [
    {
      id: 'front',
      label: 'Front Cabin (2+2)',
      cells: [
        { type: 'door', colSpan: 2, label: 'Front Door' },
        { type: 'aisle', colSpan: 1 },
        { type: 'driver', colSpan: 2, label: 'Driver' },
      ],
    },
    {
      id: 'row',
      label: 'Luxury 2+2 Row',
      cells: [
        ...seats(2),
        { type: 'aisle', colSpan: 1 },
        ...seats(2),
      ],
    },
    {
      id: 'rear',
      label: 'Rear Door + 2 Right',
      cells: [
        { type: 'door', colSpan: 2, label: 'Rear Door' },
        { type: 'aisle', colSpan: 1 },
        ...seats(2),
      ],
    },
    {
      id: 'back',
      label: '5-Seat Continuous Back Row',
      cells: seats(5),
    },
  ],
}

const cellsFor = (mode: CoachMode, id: TemplateId): LayoutCell[] =>
  (TEMPLATES[mode].find((template) => template.id === id)?.cells ?? []).map(
    (cell) => ({ ...cell }),
  )

const labelFor = (mode: CoachMode, id: TemplateId) =>
  TEMPLATES[mode].find((template) => template.id === id)?.label ?? id

const countSeats = (rows: LayoutCell[][]) =>
  rows.reduce(
    (total, row) =>
      total + row.filter((cell) => cell.type === 'seat' && cell.seatCode).length,
    0,
  )

const assignSeatCodes = (rows: LayoutCell[][]): LayoutCell[][] => {
  let rowNumber = 0
  return rows.map((row) => {
    if (!row.some((cell) => cell.type === 'seat')) return row
    rowNumber += 1
    let seatIndex = 0
    return row.map((cell) => {
      if (cell.type !== 'seat') return cell
      const code = `${rowNumber}${String.fromCharCode(65 + seatIndex)}`
      seatIndex += 1
      return { ...cell, seatCode: code }
    })
  })
}

const formatDate = (value: string) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export default function AdminPanel({
  onClose,
  buses,
  reservations,
  onRefresh,
}: AdminPanelProps) {
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('reservations')
  const [busFilter, setBusFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [pendingCancel, setPendingCancel] = useState<Reservation | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const [busName, setBusName] = useState('')
  const [coachMode, setCoachMode] = useState<CoachMode>('standard')
  const [rowKinds, setRowKinds] = useState<TemplateId[]>([])
  const [rawRows, setRawRows] = useState<LayoutCell[][]>([])
  const [builderError, setBuilderError] = useState<string | null>(null)
  const [createdMessage, setCreatedMessage] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    const initialize = async () => {
      const { data } = await supabase.auth.getSession()
      if (!active) return
      setSession(data.session)
      setAuthLoading(false)
    }
    void initialize()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setAuthLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  const groupSizes = useMemo(() => {
    const counts = new Map<string, number>()
    for (const reservation of reservations) {
      counts.set(
        reservation.booking_group_id,
        (counts.get(reservation.booking_group_id) ?? 0) + 1,
      )
    }
    return counts
  }, [reservations])

  const busNames = useMemo(
    () => new Map(buses.map((bus) => [bus.id, bus.name])),
    [buses],
  )

  const bookingsPerBus = useMemo(() => {
    const counts = new Map<string, number>()
    for (const reservation of reservations) {
      counts.set(reservation.bus_id, (counts.get(reservation.bus_id) ?? 0) + 1)
    }
    return counts
  }, [reservations])

  const normalizedSearch = search.trim().toLowerCase()
  const filteredReservations = useMemo(
    () =>
      reservations.filter((reservation) => {
        if (busFilter !== 'all' && reservation.bus_id !== busFilter) return false
        if (!normalizedSearch) return true
        return [reservation.student_name, reservation.student_id, reservation.seat_code].some(
          (value) => value.toLowerCase().includes(normalizedSearch),
        )
      }),
    [reservations, busFilter, normalizedSearch],
  )

  const previewRows = useMemo(() => assignSeatCodes(rawRows), [rawRows])
  const previewBus: Bus = {
    id: 'preview',
    name: busName.trim() || 'New Bus Preview',
    layout_matrix: previewRows,
    is_active: true,
    created_at: '',
  }

  const handleSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAuthLoading(true)
    setAuthError(null)

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })

    if (error) {
      setAuthError(error.message)
      setAuthLoading(false)
      return
    }

    setSession(data.session)
    setPassword('')
    setAuthLoading(false)
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    onClose()
  }

  const handleCancelReservation = async (wholeGroup: boolean) => {
    if (!pendingCancel) return
    setWorking(true)
    setActionError(null)

    const query = supabase.from('reservations').delete()
    const { error } = wholeGroup
      ? await query.eq('booking_group_id', pendingCancel.booking_group_id)
      : await query.eq('id', pendingCancel.id)

    setWorking(false)
    if (error) {
      setActionError(error.message)
      return
    }

    setPendingCancel(null)
    await onRefresh()
  }

  const handleDeleteBus = async (bus: Bus) => {
    setWorking(true)
    setActionError(null)
    const { error } = await supabase.from('buses').delete().eq('id', bus.id)
    setWorking(false)
    if (error) {
      setActionError(error.message)
      return
    }
    await onRefresh()
  }

  const handleExportCsv = () => {
    const header = ['Bus', 'Seat', 'Student Name', 'Index Number', 'Type', 'Booked At']
    const escape = (value: string) => `"${value.replaceAll('"', '""')}"`
    const lines = filteredReservations.map((reservation) =>
      [
        busNames.get(reservation.bus_id) ?? 'Unknown Bus',
        reservation.seat_code,
        reservation.student_name,
        reservation.student_id,
        (groupSizes.get(reservation.booking_group_id) ?? 0) > 1 ? 'Couple' : 'Single',
        formatDate(reservation.created_at),
      ]
        .map(escape)
        .join(','),
    )
    const csv = [header.map(escape).join(','), ...lines].join('\r\n')
    const url = URL.createObjectURL(
      new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = `bus-attendance-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleModeChange = (mode: CoachMode) => {
    setCoachMode(mode)
    setRowKinds([])
    setRawRows([])
    setBuilderError(null)
    setCreatedMessage(null)
  }

  const applyPreset = (preset: 'full' | 'empty') => {
    setBuilderError(null)
    setCreatedMessage(null)
    if (preset === 'empty') {
      setRowKinds([])
      setRawRows([])
      return
    }
    const kinds: TemplateId[] = [
      'front',
      ...Array.from({ length: 9 }, () => 'row' as TemplateId),
      'rear',
      'back',
    ]
    setRowKinds(kinds)
    setRawRows(kinds.map((kind) => cellsFor(coachMode, kind)))
    setBusName((current) => current || `Bus ${String(buses.length + 1).padStart(2, '0')}`)
  }

  const appendRow = (id: TemplateId) => {
    setRowKinds((current) => [...current, id])
    setRawRows((current) => [...current, cellsFor(coachMode, id)])
    setCreatedMessage(null)
  }

  const removeRow = (index: number) => {
    setRowKinds((current) => current.filter((_, position) => position !== index))
    setRawRows((current) => current.filter((_, position) => position !== index))
    setCreatedMessage(null)
  }

  const handleCreateBus = async () => {
    const name = busName.trim()
    if (!name) {
      setBuilderError('Enter a name for the new bus.')
      return
    }
    if (previewRows.length === 0) {
      setBuilderError('Add at least one row to the layout.')
      return
    }

    setWorking(true)
    setBuilderError(null)
    setCreatedMessage(null)
    const { error } = await supabase.from('buses').insert({
      name,
      layout_matrix: previewRows,
      is_active: true,
    })
    setWorking(false)

    if (error) {
      setBuilderError(error.message)
      return
    }

    setCreatedMessage(`${name} saved with ${countSeats(previewRows)} seats.`)
    setBusName('')
    setRowKinds([])
    setRawRows([])
    await onRefresh()
  }

  if (authLoading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm">
        <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 px-5 py-4 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-teal-400" />
          Checking admin session…
        </div>
      </div>
    )
  }

  if (!session) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm">
        <form
          onSubmit={handleSignIn}
          className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60"
        >
          <div className="mb-5 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-2">
                <ShieldCheck className="h-5 w-5 text-teal-400" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Admin Login</h2>
                <p className="text-xs text-slate-500">Sign in with your Supabase account</p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close admin"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs text-slate-400">Email</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setAuthError(null)
                }}
                placeholder="admin@example.com"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-slate-400">Password</span>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value)
                  setAuthError(null)
                }}
                placeholder="••••••••"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
              />
            </label>
          </div>

          {authError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-lg border border-rose-900/60 bg-rose-950/50 px-3 py-2 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {authError}
            </div>
          )}

          <button
            type="submit"
            disabled={authLoading}
            className="mt-5 w-full rounded-lg bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {authLoading ? 'Signing in…' : 'Sign In'}
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/90 p-3 backdrop-blur-sm sm:p-8">
      <div className="w-full max-w-5xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl shadow-black/60">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-teal-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Admin Panel</h2>
              <p className="text-xs text-slate-500">Reservations and bus layouts</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 transition hover:border-teal-500/50 hover:text-teal-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>

        <div className="flex gap-2 border-b border-slate-800 px-5 py-3 sm:px-6">
          {([
            ['reservations', 'Reservations Manager'],
            ['builder', 'Dynamic Bus Builder'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === id
                  ? 'bg-teal-500 text-slate-950'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-teal-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-5 sm:p-6">
          {actionError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-rose-900/60 bg-rose-950/50 px-3 py-2 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {actionError}
            </div>
          )}

          {tab === 'reservations' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="mb-1 block text-[11px] text-slate-400">Bus</span>
                  <select
                    value={busFilter}
                    onChange={(event) => setBusFilter(event.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
                  >
                    <option value="all">All Buses</option>
                    {buses.map((bus) => (
                      <option key={bus.id} value={bus.id}>
                        {bus.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-52 flex-1">
                  <span className="mb-1 block text-[11px] text-slate-400">Search</span>
                  <input
                    type="text"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Name, index number, or seat code"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-2 rounded-lg border border-teal-500/40 bg-teal-500/10 px-3 py-2 text-xs text-teal-300 transition hover:bg-teal-500/20"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Bus</th>
                      <th className="px-3 py-2.5">Seat</th>
                      <th className="px-3 py-2.5">Student Name</th>
                      <th className="px-3 py-2.5">Index Number</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5">Booked At</th>
                      <th className="px-3 py-2.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {filteredReservations.map((reservation) => {
                      const isCouple =
                        (groupSizes.get(reservation.booking_group_id) ?? 0) > 1
                      return (
                        <tr key={reservation.id} className="hover:bg-slate-800/40">
                          <td className="px-3 py-2.5 text-slate-300">
                            {busNames.get(reservation.bus_id) ?? 'Unknown Bus'}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="rounded bg-teal-500/10 px-1.5 py-0.5 font-semibold text-teal-300">
                              {reservation.seat_code}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-200">
                            {reservation.student_name}
                          </td>
                          <td className="px-3 py-2.5 text-slate-300">
                            {reservation.student_id}
                          </td>
                          <td className="px-3 py-2.5">
                            <BookingTypeBadge isCouple={isCouple} compact />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-400">
                            {formatDate(reservation.created_at)}
                          </td>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => setPendingCancel(reservation)}
                              className="rounded-md border border-rose-900/60 px-2 py-1 text-[11px] text-rose-300 transition hover:bg-rose-950/50"
                            >
                              Cancel
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {filteredReservations.length === 0 && (
                  <p className="px-4 py-8 text-center text-xs text-slate-500">
                    No reservations match the current filters.
                  </p>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Showing {filteredReservations.length} of {reservations.length} reservations
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <section>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Existing Buses
                </h3>
                <div className="space-y-2">
                  {buses.map((bus) => {
                    const bookings = bookingsPerBus.get(bus.id) ?? 0
                    return (
                      <div
                        key={bus.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3"
                      >
                        <div>
                          <p className="text-sm font-medium text-slate-100">
                            {bus.name}
                            {!bus.is_active && (
                              <span className="ml-2 text-[10px] text-slate-500">
                                Inactive
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {countSeats(bus.layout_matrix)} seats · {bookings} active{' '}
                            {bookings === 1 ? 'booking' : 'bookings'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={bookings > 0 || working}
                          title={
                            bookings > 0
                              ? 'Cancel this bus’s reservations before deleting it'
                              : 'Delete bus'
                          }
                          onClick={() => handleDeleteBus(bus)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-900/60 px-2.5 py-1.5 text-[11px] text-rose-300 transition hover:bg-rose-950/50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete Bus
                        </button>
                      </div>
                    )
                  })}
                  {buses.length === 0 && (
                    <p className="rounded-xl border border-dashed border-slate-700 px-4 py-6 text-center text-xs text-slate-500">
                      No buses yet.
                    </p>
                  )}
                </div>
              </section>

              <section className="border-t border-slate-800 pt-6">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                  New Bus Layout Builder
                </h3>

                <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
                  <span className="text-[11px] text-slate-500">Coach layout</span>
                  <div className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1">
                    {([
                      ['standard', 'Standard 2+3 Coach · 6 columns'],
                      ['luxury', 'Luxury 2+2 Coach · 5 columns'],
                    ] as const).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => handleModeChange(mode)}
                        className={`rounded-md px-3 py-1.5 text-[11px] font-medium transition ${
                          coachMode === mode
                            ? 'bg-teal-500 text-slate-950'
                            : 'text-slate-400 hover:text-teal-300'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="space-y-4">
                    <label className="block">
                      <span className="mb-1 block text-xs text-slate-400">Bus Name</span>
                      <input
                        type="text"
                        value={busName}
                        onChange={(event) => setBusName(event.target.value)}
                        placeholder="e.g. Bus 06"
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none"
                      />
                    </label>

                    <div>
                      <p className="mb-2 text-[11px] text-slate-500">Start from a preset</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => applyPreset('full')}
                          className="rounded-lg border border-teal-500/40 bg-teal-500/10 px-3 py-1.5 text-[11px] text-teal-300 transition hover:bg-teal-500/20"
                        >
                          {coachMode === 'standard'
                            ? 'Standard 54-Seat (2+3 + Rear Door)'
                            : 'Luxury 43-Seat (2+2 + Rear Door)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => applyPreset('empty')}
                          className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-300 transition hover:border-teal-500/50 hover:text-teal-300"
                        >
                          Custom Empty Bus
                        </button>
                      </div>
                    </div>

                    <div>
                      <p className="mb-2 text-[11px] text-slate-500">
                        Append a row template
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {TEMPLATES[coachMode].map((template) => (
                          <button
                            key={template.id}
                            type="button"
                            onClick={() => appendRow(template.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:border-teal-500/50 hover:text-teal-300"
                          >
                            <Plus className="h-3 w-3" />
                            {template.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-950/50">
                      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
                        <p className="text-[11px] text-slate-400">
                          {rowKinds.length} rows · {countSeats(previewRows)} seats
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setRowKinds([])
                            setRawRows([])
                          }}
                          className="text-[11px] text-slate-500 transition hover:text-rose-300"
                        >
                          Clear all rows
                        </button>
                      </div>
                      <div className="max-h-52 space-y-1 overflow-y-auto p-2">
                        {rowKinds.map((kind, index) => (
                          <div
                            key={`${kind}-${index}`}
                            className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-3 py-1.5"
                          >
                            <span className="text-[11px] text-slate-300">
                              {index + 1}. {labelFor(coachMode, kind)}
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove row ${index + 1}`}
                              onClick={() => removeRow(index)}
                              className="text-slate-500 transition hover:text-rose-300"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        {rowKinds.length === 0 && (
                          <p className="px-2 py-4 text-center text-[11px] text-slate-500">
                            No rows yet — choose a preset or append a row template.
                          </p>
                        )}
                      </div>
                    </div>

                    {builderError && (
                      <p
                        role="alert"
                        className="flex items-start gap-2 text-xs text-rose-300"
                      >
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {builderError}
                      </p>
                    )}
                    {createdMessage && (
                      <p className="flex items-start gap-2 text-xs text-teal-300">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {createdMessage}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={working}
                      onClick={handleCreateBus}
                      className="w-full rounded-lg bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {working ? 'Saving…' : 'Save New Bus'}
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                    <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Live Layout Preview
                    </p>
                    <BusSeatMap
                      bus={previewBus}
                      bookedSeatsByCode={{}}
                      bookingMode="single"
                      selectedSeats={[]}
                      onSelectSeats={() => undefined}
                    />
                    {previewRows.length === 0 && (
                      <p className="mt-2 text-center text-[11px] text-slate-500">
                        Rows appear here as you build the layout.
                      </p>
                    )}
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      {pendingCancel && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl shadow-black/60">
            <h3 className="text-sm font-semibold text-slate-100">Cancel reservation?</h3>
            <p className="mt-2 text-xs text-slate-400">
              Seat {pendingCancel.seat_code} · {pendingCancel.student_name} ·{' '}
              {pendingCancel.student_id}
            </p>
            {(groupSizes.get(pendingCancel.booking_group_id) ?? 0) > 1 && (
              <p className="mt-3 rounded-lg border border-amber-800/50 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
                This seat is part of a couple booking. Choose whether to cancel only this
                seat or the entire group.
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={working}
                onClick={() => handleCancelReservation(false)}
                className="rounded-lg border border-rose-900/60 px-3 py-2 text-xs text-rose-300 transition hover:bg-rose-950/50 disabled:opacity-50"
              >
                Cancel Seat Only
              </button>
              {(groupSizes.get(pendingCancel.booking_group_id) ?? 0) > 1 && (
                <button
                  type="button"
                  disabled={working}
                  onClick={() => handleCancelReservation(true)}
                  className="rounded-lg bg-rose-800 px-3 py-2 text-xs font-medium text-rose-100 transition hover:bg-rose-700 disabled:opacity-50"
                >
                  Cancel Entire Couple Group
                </button>
              )}
              <button
                type="button"
                onClick={() => setPendingCancel(null)}
                className="ml-auto rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 transition hover:bg-slate-800"
              >
                Keep booking
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
