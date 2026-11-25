import { useState } from 'react'
import type { FormEvent } from 'react'
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, Ticket } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Bus, SeatBookingInput } from '../types/bus'
import BookingTypeBadge from './BookingTypeBadge'

type BookingPanelProps = {
  selectedBus: Bus
  bookingMode: 'single' | 'couple'
  selectedSeats: string[]
  onClearSelection: () => void
  onBookingSuccess: () => void
}

type StudentFields = { name: string; id: string }
type FormState = { key: string; values: Record<string, StudentFields> }
type FormError = { key: string; message: string }
type Confirmation = { busName: string; seatCodes: string[] }

const emptyFields = (seats: string[]): Record<string, StudentFields> =>
  Object.fromEntries(seats.map((seat) => [seat, { name: '', id: '' }]))

export default function BookingPanel({
  selectedBus,
  bookingMode,
  selectedSeats,
  onClearSelection,
  onBookingSuccess,
}: BookingPanelProps) {
  const [formState, setFormState] = useState<FormState>({
    key: '',
    values: {},
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<FormError | null>(null)
  const [confirmed, setConfirmed] = useState<Confirmation | null>(null)

  const signature = `${selectedBus.id}|${selectedSeats.join('|')}`
  const values =
    formState.key === signature ? formState.values : emptyFields(selectedSeats)
  const visibleError = error?.key === signature ? error.message : null

  const ready =
    bookingMode === 'single' ? selectedSeats.length === 1 : selectedSeats.length === 2
  const remaining = (bookingMode === 'single' ? 1 : 2) - selectedSeats.length

  const updateField = (seat: string, field: keyof StudentFields, value: string) => {
    const next = {
      ...values,
      [seat]: { ...(values[seat] ?? { name: '', id: '' }), [field]: value },
    }
    setFormState({ key: signature, values: next })
    setConfirmed(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!ready || submitting) return

    const fields = selectedSeats.map((seat) => ({
      seat,
      name: (values[seat]?.name ?? '').trim(),
      id: (values[seat]?.id ?? '').trim().toUpperCase(),
    }))

    if (fields.some((field) => !field.name || !field.id)) {
      setError({
        key: signature,
        message: 'Please enter the full name and index number for every selected seat.',
      })
      return
    }

    if (bookingMode === 'couple' && fields[0].id === fields[1].id) {
      setError({
        key: signature,
        message: 'Each student in a couple booking needs a different index number.',
      })
      return
    }

    const seats: SeatBookingInput[] = fields.map((field) => ({
      seat_code: field.seat,
      student_id: field.id,
      student_name: field.name,
    }))

    setSubmitting(true)
    setError(null)

    const { error: rpcError } = await supabase.rpc('book_seats', {
      p_bus_id: selectedBus.id,
      p_seats: seats,
    })

    setSubmitting(false)

    if (rpcError) {
      setError({ key: signature, message: rpcError.message })
      return
    }

    setConfirmed({ busName: selectedBus.name, seatCodes: selectedSeats })
    onBookingSuccess()
  }

  return (
    <aside className="sticky top-24 self-start rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-xl shadow-black/20 lg:p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-teal-400">
            Reservation
          </p>
          <h2 className="mt-1 text-base font-semibold text-slate-100">
            {selectedBus.name}
          </h2>
        </div>
        {selectedSeats.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setConfirmed(null)
              onClearSelection()
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-400 transition hover:border-teal-500/50 hover:text-teal-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>

      {confirmed && selectedSeats.length === 0 ? (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-5 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-teal-400" />
          <h3 className="mt-3 text-sm font-semibold text-teal-100">
            Seats confirmed on {confirmed.busName}
          </h3>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {confirmed.seatCodes.map((seat) => (
              <span
                key={seat}
                className="rounded-md bg-teal-500 px-2.5 py-1 text-xs font-bold text-slate-950"
              >
                {seat}
              </span>
            ))}
          </div>
          <p className="mt-3 text-xs text-teal-200/70">
            Your seats are reserved. Use “My Booking” to look them up anytime.
          </p>
          <button
            type="button"
            onClick={() => setConfirmed(null)}
            className="mt-4 text-xs font-medium text-teal-300 underline-offset-4 hover:underline"
          >
            Book another seat
          </button>
        </div>
      ) : !ready ? (
        <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/50 p-5 text-center">
          <Ticket className="mx-auto h-7 w-7 text-teal-400/80" />
          <h3 className="mt-3 text-sm font-medium text-slate-200">
            {remaining === 0
              ? 'No seats selected'
              : `${remaining} more seat${remaining > 1 ? 's' : ''} to select`}
          </h3>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            {bookingMode === 'single'
              ? 'Click any available seat on the bus map, then fill in your details here.'
              : selectedSeats.length === 1
                ? `Seat ${selectedSeats[0]} is selected. Click one of the pulsing adjacent seats in the same row to complete your pair.`
                : 'Click two adjacent available seats in the same row to start a couple booking.'}
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-400">
              Seats:{' '}
              <span className="font-semibold text-teal-300">
                {selectedSeats.join(' & ')}
              </span>
            </p>
            <BookingTypeBadge isCouple={bookingMode === 'couple'} compact />
          </div>

          {visibleError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-900/60 bg-rose-950/60 px-3 py-2 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{visibleError}</span>
            </div>
          )}

          {selectedSeats.map((seat, index) => (
            <div key={seat} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-400">
                {bookingMode === 'couple' ? `Student ${index + 1} · ` : ''}Seat {seat}
              </p>
              <div className="space-y-3">
                <label className="block">
                  <span className="mb-1 block text-xs text-slate-400">
                    Student Full Name
                  </span>
                  <input
                    type="text"
                    value={values[seat]?.name ?? ''}
                    onChange={(event) => updateField(seat, 'name', event.target.value)}
                    placeholder="e.g. Amara Perera"
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-slate-400">
                    Index Number
                  </span>
                  <input
                    type="text"
                    value={values[seat]?.id ?? ''}
                    onChange={(event) =>
                      updateField(seat, 'id', event.target.value.trim().toUpperCase())
                    }
                    placeholder="e.g. 240000X"
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-medium uppercase tracking-wide text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                  />
                </label>
              </div>
            </div>
          ))}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? 'Reserving seats…' : 'Confirm Booking'}
          </button>
        </form>
      )}
    </aside>
  )
}
