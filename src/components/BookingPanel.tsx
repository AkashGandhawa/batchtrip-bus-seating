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
  generateGroupReceiptPng,
} from '../lib/receiptGenerator'
import { supabase } from '../lib/supabase'
import type { BookingSettings, BookingType, Bus, SeatBookingInput } from '../types/bus'
import BookingTypeBadge from './BookingTypeBadge'

type BookingPanelProps = {
  selectedBus: Bus
  bookingMode: BookingType
  selectedSeats: string[]
  stolenSeats: string[]
  onClearSelection: () => void
  onBookingSuccess: () => void
  onRefetch: () => Promise<void>
  onDraftDirtyChange?: (dirty: boolean) => void
  bookingSettings: BookingSettings
  availableSeats: number
}

type PassengerSlot = {
  slotIndex: number
  seatCode: string | null
  studentName: string
  studentId: string
  conflictError?: string
}
type FormError = { key: string; message: string }
type Confirmation = {
  busName: string
  registrationNumber?: string
  busAccentHex?: string | null
  bookingType: 'Single' | 'Couple' | 'Group'
  bookingGroupId?: string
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

export default function BookingPanel({
  selectedBus,
  bookingMode,
  selectedSeats,
  stolenSeats,
  onClearSelection,
  onBookingSuccess,
  onRefetch,
  onDraftDirtyChange,
  bookingSettings,
  availableSeats,
}: BookingPanelProps) {
  const [slots, setSlots] = useState<PassengerSlot[]>([])
  const slotsRef = useRef<PassengerSlot[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<FormError | null>(null)
  const [confirmed, setConfirmed] = useState<Confirmation | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [honeypot, setHoneypot] = useState('')
  const [submitCooldown, setSubmitCooldown] = useState(false)
  const mountedAtRef = useRef(0)
  const interactedRef = useRef(false)
  const cooldownTimerRef = useRef<number | null>(null)
  const prevBusIdRef = useRef(selectedBus.id)

  useEffect(() => {
    slotsRef.current = slots
  }, [slots])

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
  const hasConflictedSlot = slots.some((s) => Boolean(s.conflictError))
  // A conflict is "live" while a slot is waiting for a new seat, or while App
  // has already flagged a selected seat as taken but the sync has not run yet.
  const hasStolenSeats =
    hasConflictedSlot || stolenSeats.some((seat) => selectedSeats.includes(seat))
  const visibleError =
    error && (error.key === signature || hasStolenSeats) ? error.message : null
  const visibleReview = !hasStolenSeats && review?.key === signature ? review : null
  const visibleConfirmation =
    !hasStolenSeats && confirmed && selectedSeats.length === 0 ? confirmed : null

  useEffect(() => {
    if (prevBusIdRef.current !== selectedBus.id) {
      prevBusIdRef.current = selectedBus.id
      setSlots([])
      setError(null)
      setReview(null)
      setConfirmed(null)
    }
  }, [selectedBus.id])

  const prevBookingModeRef = useRef(bookingMode)
  useEffect(() => {
    if (prevBookingModeRef.current === bookingMode) return
    prevBookingModeRef.current = bookingMode
    setSlots([])
    setError(null)
    setReview(null)
    setConfirmed(null)
  }, [bookingMode])

  // The ONLY reconciler between the map selection and the passenger slots.
  // Slots are never rebuilt from scratch here: each slot (name + index) is kept
  // and only its seatCode is updated, so a stolen seat can never wipe a draft.
  useEffect(() => {
    setSlots((prev) => {
      const next = prev.map((slot) => ({ ...slot }))
      const selectedSet = new Set(selectedSeats)
      const stolenSet = new Set(stolenSeats)
      let changed = false

      // 1) Seats taken by someone else lose only their seatCode; passenger data stays.
      for (const slot of next) {
        if (!slot.seatCode || !stolenSet.has(slot.seatCode)) continue
        const code = slot.seatCode
        slot.seatCode = null
        slot.conflictError = `Seat ${code} was just taken — click another available seat to assign this passenger`
        changed = true
      }

      // 2) Seats the user unclicked are unassigned, but typed data is preserved.
      for (const slot of next) {
        if (!slot.seatCode || selectedSet.has(slot.seatCode)) continue
        slot.seatCode = null
        changed = true
      }

      // 3) Fresh selections refill unassigned slots first, keeping their data.
      for (const seat of selectedSeats) {
        if (stolenSet.has(seat)) continue
        if (next.some((slot) => slot.seatCode === seat)) continue
        const emptySlot = next.find((slot) => slot.seatCode === null)
        if (emptySlot) {
          emptySlot.seatCode = seat
          emptySlot.conflictError = undefined
        } else {
          const slotIndex =
            next.length > 0 ? Math.max(...next.map((slot) => slot.slotIndex)) + 1 : 0
          next.push({ slotIndex, seatCode: seat, studentName: '', studentId: '' })
        }
        changed = true
      }

      // 4) Drop only placeholder slots that never held a passenger or a conflict.
      const compacted = next.filter(
        (slot) =>
          slot.seatCode !== null ||
          Boolean(slot.conflictError) ||
          Boolean(slot.studentName.trim() || slot.studentId.trim()),
      )

      if (!changed && compacted.length === prev.length) return prev
      return compacted
    })
  }, [selectedSeats, stolenSeats])

  useEffect(() => {
    const dirty = slots.some((s) => Boolean(s.studentName.trim() || s.studentId.trim()))
    onDraftDirtyChange?.(dirty)
  }, [onDraftDirtyChange, slots])

  const groupMax = bookingSettings.group_max_seats
    ? Math.min(bookingSettings.group_max_seats, availableSeats)
    : availableSeats
  const ready =
    bookingMode === 'single'
      ? selectedSeats.length === 1
      : bookingMode === 'couple'
        ? selectedSeats.length === 2
        : selectedSeats.length >= 3 && selectedSeats.length <= Math.max(3, groupMax)
  const remaining =
    bookingMode === 'group'
      ? Math.max(0, 3 - selectedSeats.length)
      : (bookingMode === 'single' ? 1 : 2) - selectedSeats.length

  const updateSlotField = (slotIndex: number, field: 'studentName' | 'studentId', value: string) => {
    setSlots((prev) =>
      prev.map((s) => (s.slotIndex === slotIndex ? { ...s, [field]: value } : s)),
    )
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

    const assignedSlots = slots.filter((s): s is PassengerSlot & { seatCode: string } => Boolean(s.seatCode))
    const fields = assignedSlots.map((s) => ({
      seat: s.seatCode,
      name: s.studentName.trim(),
      id: s.studentId.trim().toUpperCase(),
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
        message: 'Index numbers must be 6 digits followed by a letter (e.g. 240000X).',
      })
      return
    }

    const ids = fields.map((field) => field.id)
    if (new Set(ids).size !== ids.length) {
      setError({
        key: signature,
        message: 'Each student in this booking needs a different index number.',
      })
      return
    }

    if (bookingMode === 'group' && (fields.length < 3 || fields.length > Math.max(3, groupMax))) {
      setError({
        key: signature,
        message: `Group bookings must include 3 to ${Math.max(3, groupMax)} seats on this bus.`,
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

    const { data: bookingGroupId, error: rpcError } = await supabase.rpc('book_seats', {
      p_bus_id: selectedBus.id,
      p_seats: seats,
    })

    setSubmitting(false)

    if (rpcError) {
      const conflict = /just booked by someone else|already booked|not available|could not be completed/i.test(
        rpcError.message,
      )
      setError({
        key: signature,
        message: conflict
          ? 'One or more selected seats were just booked by someone else. Your passenger details are safe — pick another available seat for the highlighted passenger(s).'
          : rpcError.message,
      })
      startSubmitCooldown()
      if (conflict) {
        setReview(null)
        // Re-sync reservations so App can flag exactly which seats are now
        // booked. The reconciler above then unassigns only those slots and
        // keeps every typed name / index number untouched.
        await onRefetch()
      } else {
        void onRefetch()
      }
      return
    }

    clearSubmitCooldown()
    setReview(null)
    // Successful booking is one of the few moments where a hard reset is correct.
    setSlots([])
    setConfirmed({
      busName: visibleReview.busName,
      registrationNumber: selectedBus.registration_number,
      busAccentHex: selectedBus.accent_color,
      bookingType:
        bookingMode === 'group' ? 'Group' : bookingMode === 'couple' ? 'Couple' : 'Single',
      bookingGroupId: typeof bookingGroupId === 'string' ? bookingGroupId : undefined,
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
              setSlots([])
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
          {visibleConfirmation.bookingType === 'Group' ? (
            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => generateGroupReceiptPng({ ...visibleConfirmation, groupLeaderName: visibleConfirmation.seats[0]?.studentName })}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-teal-400"
              >
                <Download className="h-4 w-4" />
                Download Combined Group Receipt (PNG)
              </button>
              <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-2 text-left">
                <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Individual member receipts
                </p>
                {visibleConfirmation.seats.map((seat, index) => (
                  <button
                    key={`${seat.seatCode}-${seat.studentId}`}
                    type="button"
                    onClick={() =>
                      downloadReceipt({
                        ...visibleConfirmation,
                        bookingType: 'Group',
                        seats: [seat],
                      })
                    }
                    className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[11px] text-teal-300 transition hover:bg-teal-500/10"
                  >
                    <span className="truncate">{index === 0 ? 'Leader' : `Member ${index + 1}`}: {seat.studentName} ({seat.seatCode})</span>
                    <Download className="h-3.5 w-3.5 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => downloadReceipt({ ...visibleConfirmation })}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-teal-500/40 bg-teal-500/10 px-4 py-2.5 text-xs font-semibold text-teal-300 transition hover:bg-teal-500/20"
            >
              <Download className="h-4 w-4" />
              Download Receipt (PNG)
            </button>
          )}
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
      ) : !ready && slots.length === 0 ? (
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
              : bookingMode === 'couple'
                ? selectedSeats.length === 1
                  ? `Seat ${selectedSeats[0]} is selected. Click one of the pulsing adjacent seats in the same row to complete your pair.`
                  : 'Click two adjacent available seats in the same row to start a couple booking.'
                : `Select any ${3}-${Math.max(3, groupMax)} available seats on this bus. Selected: ${selectedSeats.length} seats (minimum 3).`}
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
              {bookingMode === 'group' ? (
                <>
                  Selected:{' '}
                  <span className="font-semibold text-teal-300">
                    {selectedSeats.length} seats (minimum 3)
                  </span>
                </>
              ) : (
                <>
                  Seats:{' '}
                  <span className="font-semibold text-teal-300">
                    {selectedSeats.length > 0
                      ? selectedSeats.join(' & ')
                      : 'none — pick a new seat'}
                  </span>
                </>
              )}
            </p>
            <BookingTypeBadge bookingType={bookingMode} compact />
          </div>

          {!ready && (
            <div
              role="note"
              className="rounded-lg border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-[11px] leading-relaxed text-amber-200"
            >
              {hasConflictedSlot
                ? 'A selected seat was taken. Pick a new available seat for each highlighted passenger to continue.'
                : `Select ${remaining} more seat${remaining === 1 ? '' : 's'} to continue.`}
            </div>
          )}

          {visibleError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-900/60 bg-rose-950/60 px-3 py-2 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{visibleError}</span>
            </div>
          )}

          <div className={bookingMode === 'group' ? 'max-h-[22rem] space-y-3 overflow-y-auto pr-1' : 'space-y-3'}>
          {slots.map((slot, index) => {
            const conflicted = slot.seatCode === null
            const seat = slot.seatCode
            return (
            <div
              key={slot.slotIndex}
              className={`rounded-xl border p-4 ${
                conflicted
                  ? 'border-amber-500/70 bg-amber-950/30'
                  : 'border-slate-800 bg-slate-950/60'
              }`}
            >
              <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-400">
                {conflicted
                  ? `Passenger ${index + 1} · Seat unassigned`
                  : bookingMode === 'single'
                    ? `Seat ${seat}`
                    : bookingMode === 'couple'
                      ? `Student ${index + 1} · Seat ${seat}`
                      : index === 0
                        ? `Group Leader (Passenger 1) · Seat ${seat}`
                        : `Passenger ${index + 1} · Seat ${seat}`}
              </p>
              {conflicted && slot.conflictError && (
                <p className="mb-3 rounded-md border border-amber-500/40 bg-amber-950/40 px-2.5 py-2 text-[11px] text-amber-200">
                  {slot.conflictError}
                </p>
              )}
              <div className="space-y-3">
                <label className="block">
                  <span className="mb-1 block text-xs text-slate-400">
                    Student Full Name
                  </span>
                  <input
                    type="text"
                    value={slot.studentName}
                    onChange={(event) => updateSlotField(slot.slotIndex, 'studentName', event.target.value)}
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
                    value={slot.studentId}
                    onChange={(event) =>
                      updateSlotField(slot.slotIndex, 'studentId', event.target.value.trim().toUpperCase())
                    }
                    placeholder="e.g. 240000X"
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-medium uppercase tracking-wide text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                  />
                  <span className="mt-1 block text-[10px] text-slate-500">
                    Format: 6 digits then a letter (e.g. 240000X)
                  </span>
                </label>
              </div>
            </div>
            )
          })}
          </div>

          <button
            type="submit"
            disabled={submitting || !ready}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Review Booking
          </button>
        </form>
      )}
    </aside>
  )
}
