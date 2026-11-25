import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  Ticket,
} from 'lucide-react'
import {
  downloadReceipt,
  EXPRESSWAY_SAFETY_NOTICE,
} from '../lib/receiptGenerator'
import { supabase } from '../lib/supabase'
import type { Bus, SeatBookingInput } from '../types/bus'
import BookingTypeBadge from './BookingTypeBadge'

type BookingPanelProps = {
  selectedBus: Bus
  bookingMode: 'single' | 'couple'
  selectedSeats: string[]
  stolenSeats: string[]
  onClearSelection: () => void
  onBookingSuccess: () => void
  onRefetch: () => Promise<void>
}

type StudentFields = { name: string; id: string }
type FormState = { key: string; values: Record<string, StudentFields> }
type FormError = { key: string; message: string }
type Confirmation = {
  busName: string
  registrationNumber?: string
  busAccentHex?: string | null
  bookingType: 'Single' | 'Couple'
  seats: { seatCode: string; studentName: string; studentId: string }[]
}
type Review = {
  key: string
  busName: string
  fields: { seat: string; name: string; id: string }[]
}

const MIN_HUMAN_DELAY_MS = 1500
const RETRY_COOLDOWN_MS = 3000
const INDEX_PATTERN = /^[0-9]{6}[A-Za-z]$/

const emptyFields = (seats: string[]): Record<string, StudentFields> =>
  Object.fromEntries(seats.map((seat) => [seat, { name: '', id: '' }]))

export default function BookingPanel({
  selectedBus,
  bookingMode,
  selectedSeats,
  stolenSeats,
  onClearSelection,
  onBookingSuccess,
  onRefetch,
}: BookingPanelProps) {
  const [formState, setFormState] = useState<FormState>({
    key: '',
    values: {},
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<FormError | null>(null)
  const [confirmed, setConfirmed] = useState<Confirmation | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [honeypot, setHoneypot] = useState('')
  const [submitCooldown, setSubmitCooldown] = useState(false)
  const mountedAtRef = useRef(0)
  const interactedRef = useRef(false)
  const cooldownTimerRef = useRef<number | null>(null)

  useEffect(() => {
    mountedAtRef.current = Date.now()
    const markInteraction = () => {
      interactedRef.current = true
    }
    window.addEventListener('pointerdown', markInteraction, { once: true })
    window.addEventListener('keydown', markInteraction, { once: true })
    return () => {
      window.removeEventListener('pointerdown', markInteraction)
      window.removeEventListener('keydown', markInteraction)
      if (cooldownTimerRef.current !== null) {
        window.clearTimeout(cooldownTimerRef.current)
      }
    }
  }, [])

  const signature = `${selectedBus.id}|${selectedSeats.join('|')}`
  const values =
    formState.key === signature ? formState.values : emptyFields(selectedSeats)
  const hasStolenSeats = stolenSeats.length > 0
  const visibleError = error?.key === signature ? error.message : null
  const visibleReview = !hasStolenSeats && review?.key === signature ? review : null
  const visibleConfirmation =
    !hasStolenSeats && confirmed && selectedSeats.length === 0 ? confirmed : null

  const ready =
    bookingMode === 'single' ? selectedSeats.length === 1 : selectedSeats.length === 2
  const remaining = (bookingMode === 'single' ? 1 : 2) - selectedSeats.length

  const updateField = (seat: string, field: keyof StudentFields, value: string) => {
    const next = {
      ...values,
      [seat]: { ...(values[seat] ?? { name: '', id: '' }), [field]: value },
    }
    setFormState({ key: signature, values: next })
    setError(null)
    setReview(null)
    setConfirmed(null)
  }

  const startSubmitCooldown = () => {
    setSubmitCooldown(true)
    if (cooldownTimerRef.current !== null) {
      window.clearTimeout(cooldownTimerRef.current)
    }
    cooldownTimerRef.current = window.setTimeout(() => {
      setSubmitCooldown(false)
      cooldownTimerRef.current = null
    }, RETRY_COOLDOWN_MS)
  }

  const clearSubmitCooldown = () => {
    if (cooldownTimerRef.current !== null) {
      window.clearTimeout(cooldownTimerRef.current)
      cooldownTimerRef.current = null
    }
    setSubmitCooldown(false)
  }

  const handleReview = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!ready || submitting) return
    if (
      honeypot.trim() ||
      !interactedRef.current ||
      Date.now() - mountedAtRef.current < MIN_HUMAN_DELAY_MS
    ) {
      return
    }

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

    if (fields.some((field) => !INDEX_PATTERN.test(field.id))) {
      setError({
        key: signature,
        message: 'Index numbers must be 6 digits followed by a letter (e.g. 245535A).',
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

    setError(null)
    setReview({ key: signature, busName: selectedBus.name, fields })
  }

  const handleConfirm = async () => {
    if (!visibleReview || submitting || submitCooldown) return

    const seats: SeatBookingInput[] = visibleReview.fields.map((field) => ({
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
      startSubmitCooldown()
      void onRefetch()
      return
    }

    clearSubmitCooldown()
    setReview(null)
    setConfirmed({
      busName: visibleReview.busName,
      registrationNumber: selectedBus.registration_number,
      busAccentHex: selectedBus.accent_color,
      bookingType: bookingMode === 'couple' ? 'Couple' : 'Single',
      seats: visibleReview.fields.map((field) => ({
        seatCode: field.seat,
        studentName: field.name,
        studentId: field.id,
      })),
    })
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
              setError(null)
              setReview(null)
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

      {hasStolenSeats && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2 rounded-xl border border-amber-500/60 bg-amber-950/50 p-3 text-xs font-medium leading-relaxed text-amber-200 shadow-lg shadow-amber-950/20"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <span>
            One of your selected seats was just taken by another student. Please choose
            another available seat.
          </span>
        </div>
      )}

      {visibleConfirmation ? (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-5 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-teal-400" />
          <h3 className="mt-3 text-sm font-semibold text-teal-100">
            Seats confirmed on {visibleConfirmation.busName}
          </h3>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {visibleConfirmation.seats.map((seat) => (
              <span
                key={seat.seatCode}
                className="rounded-md bg-teal-500 px-2.5 py-1 text-xs font-bold text-slate-950"
              >
                {seat.seatCode}
              </span>
            ))}
          </div>
          <p className="mt-3 text-xs text-teal-200/70">
            Your seats are reserved. Use “My Booking” to look them up anytime.
          </p>
          <div
            role="note"
            className="mt-4 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-left text-[11px] leading-relaxed text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span>{EXPRESSWAY_SAFETY_NOTICE}</span>
          </div>
          <button
            type="button"
            onClick={() =>
              downloadReceipt({
                ...visibleConfirmation,
              })
            }
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-teal-500/40 bg-teal-500/10 px-4 py-2.5 text-xs font-semibold text-teal-300 transition hover:bg-teal-500/20"
          >
            <Download className="h-4 w-4" />
            Download Receipt (PNG)
          </button>
          <button
            type="button"
            onClick={() => setConfirmed(null)}
            className="mt-3 text-xs font-medium text-teal-300 underline-offset-4 hover:underline"
          >
            Book another seat
          </button>
        </div>
      ) : visibleReview ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-teal-400">
              Final review
            </p>
            <h3 className="mt-1 text-sm font-semibold text-slate-100">
              Review your booking
            </h3>
            <dl className="mt-4 space-y-3">
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-slate-500">
                  Bus Name
                </dt>
                <dd className="mt-0.5 text-sm font-medium text-slate-100">
                  {visibleReview.busName}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-slate-500">
                  Seat Code(s)
                </dt>
                <dd className="mt-1 flex flex-wrap gap-2">
                  {visibleReview.fields.map((field) => (
                    <span
                      key={field.seat}
                      className="rounded-md bg-teal-500 px-2.5 py-1 text-xs font-bold text-slate-950"
                    >
                      {field.seat}
                    </span>
                  ))}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-slate-500">
                  Student Details
                </dt>
                <dd className="mt-1 space-y-2">
                  {visibleReview.fields.map((field, index) => (
                    <div
                      key={field.seat}
                      className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
                    >
                      <p className="text-xs font-medium text-slate-200">
                        {visibleReview.fields.length > 1
                          ? `Student ${index + 1} · `
                          : ''}
                        Seat {field.seat}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        Full Name:{' '}
                        <span className="text-slate-100">{field.name}</span>
                      </p>
                      <p className="text-xs text-slate-400">
                        Index Number:{' '}
                        <span className="text-slate-100">{field.id}</span>
                      </p>
                    </div>
                  ))}
                </dd>
              </div>
            </dl>
            <div
              role="note"
              className="mt-4 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-left text-[11px] leading-relaxed text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>{EXPRESSWAY_SAFETY_NOTICE}</span>
            </div>
          </div>

          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-amber-800/50 bg-amber-950/30 px-3 py-2 text-xs text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Changes after booking require organizer assistance. Please check every
              detail before locking your seat.
            </span>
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

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                setError(null)
                setReview(null)
              }}
              className="flex-1 rounded-lg border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800"
            >
              Back to Edit
            </button>
            <button
              type="button"
              onClick={() => void handleConfirm()}
              disabled={submitting || submitCooldown}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting
                ? 'Locking seats…'
                : submitCooldown
                  ? 'Retry available in 3s…'
                  : 'Confirm & Lock Seat'}
            </button>
          </div>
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
        <form onSubmit={handleReview} className="space-y-5">
          <div
            aria-hidden="true"
            className="absolute -left-[9999px] h-px w-px overflow-hidden opacity-0"
          >
            <label>
              Website
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(event) => setHoneypot(event.target.value)}
              />
            </label>
          </div>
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
                    placeholder="e.g. 245535A"
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-medium uppercase tracking-wide text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                  />
                  <span className="mt-1 block text-[10px] text-slate-500">
                    Format: 6 digits then a letter (e.g. 245535A)
                  </span>
                </label>
              </div>
            </div>
          ))}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Review Booking
          </button>
        </form>
      )}
    </aside>
  )
}
