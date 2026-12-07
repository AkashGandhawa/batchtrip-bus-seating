import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  Loader2,
  MinusCircle,
  Ticket,
} from 'lucide-react'
import {
  downloadReceipt,
  EXPRESSWAY_SAFETY_NOTICE,
  generateGroupReceiptPng,
} from '../lib/receiptGenerator'
import { pickRandomSeats } from '../lib/seatLayout'
import { supabase } from '../lib/supabase'
import type { BookingSettings, BookingType, Bus, SeatBookingInput } from '../types/bus'
import BookingTypeBadge from './BookingTypeBadge'

const formatBusLabel = (bus: { name: string; display_name?: string | null }) => {
  const dn = bus.display_name?.trim()
  return dn && dn !== bus.name ? `${bus.name} · ${dn}` : bus.name
}
const hasRealRegistration = (value?: string | null) => {
  const v = value?.trim()
  return Boolean(v) && !/pending/i.test(v as string)
}


type BusOption = {
  id: string
  name: string
  registration_number?: string
  available: number
  opens_at?: string | null
  open_timezone?: string
  isFull: boolean
  isOpen: boolean
}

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
  isV0Mode?: boolean
  selectionMode?: 'seat-map' | 'bus-only'
  busOptions?: BusOption[]
  onSwitchBus?: (busId: string) => void
  onSetBookingMode?: (mode: BookingType) => void
  onSetGroupCount?: (count: number) => void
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
  busDisplayName?: string | null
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
const MAX_AUTO_PICK_RETRIES = 3

const isSeatConflictMessage = (message: string) =>
  /just booked by someone else|already booked|not available|could not be completed/i.test(message)

type ReservationRow = { bus_id: string; seat_code: string }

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
  isV0Mode = false,
  selectionMode = 'seat-map',
  busOptions = [],
  onSwitchBus,
  onSetBookingMode,
  onSetGroupCount,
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



  const prevBookingModeRef = useRef(bookingMode)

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

  const isBusOnly = selectionMode === 'bus-only'
  const groupMin = Math.max(2, Math.min(bookingSettings.group_min_seats || 2, 10))
  const [groupCount, setGroupCount] = useState(groupMin)
  const [busOnlySlots, setBusOnlySlots] = useState<Array<{ slotIndex: number; studentName: string; studentId: string }>>([
    { slotIndex: 0, studentName: '', studentId: '' },
  ])

  const groupMax = bookingSettings.group_max_seats
    ? Math.min(bookingSettings.group_max_seats, availableSeats)
    : availableSeats
  const effectiveGroupMax = Math.max(groupMin, groupMax)

  useEffect(() => {
    if (prevBookingModeRef.current === bookingMode) return
    prevBookingModeRef.current = bookingMode
    setSlots([])
    setError(null)
    setReview(null)
    setConfirmed(null)
    if (bookingMode === 'group') {
      setGroupCount((current) => Math.min(Math.max(groupMin, current || groupMin), effectiveGroupMax))
    }
  }, [bookingMode, groupMin, effectiveGroupMax])

    useEffect(() => {
    if (!isBusOnly) return
    const desired = bookingMode === 'single' ? 1 : bookingMode === 'couple' ? 2 : Math.min(Math.max(groupMin, groupCount), effectiveGroupMax)
    if (bookingMode === 'group' && groupCount !== desired) setGroupCount(desired)
    setBusOnlySlots((prev) => {
      const next = prev.slice(0, desired).map((s, i) => ({ ...s, slotIndex: i }))
      while (next.length < desired) next.push({ slotIndex: next.length, studentName: '', studentId: '' })
      const same = next.length === prev.length && next.every((s, i) => s.studentName === prev[i]?.studentName && s.studentId === prev[i]?.studentId)
      return same ? prev : next
    })
  }, [isBusOnly, bookingMode, groupCount, effectiveGroupMax, groupMin])

  useEffect(() => {
    if (!isBusOnly) return
    const dirty = busOnlySlots.some((s) => Boolean(s.studentName.trim() || s.studentId.trim()))
    onDraftDirtyChange?.(dirty)
  }, [isBusOnly, busOnlySlots, onDraftDirtyChange])

  const requestedCount = isBusOnly ? (bookingMode === 'single' ? 1 : bookingMode === 'couple' ? 2 : Math.min(Math.max(groupMin, groupCount), effectiveGroupMax)) : 0
  const exceedsCapacity = isBusOnly && requestedCount > availableSeats

  useEffect(() => {
    if (prevBusIdRef.current !== selectedBus.id) {
      prevBusIdRef.current = selectedBus.id
      // /v0 uses exact seat codes tied to a bus, so clear seat-selection state on bus switch.
      // / (bus-only) keeps typed passenger details/mode/group size when switching buses.
      if (!isBusOnly) {
        setSlots([])
      } else {
        setBusOnlySlots((prev) => {
          const next = prev.slice(0, requestedCount).map((slot, i) => ({ ...slot, slotIndex: i }))
          while (next.length < requestedCount) next.push({ slotIndex: next.length, studentName: '', studentId: '' })
          const same = next.length === prev.length && next.every((slot, i) => slot.studentName === prev[i]?.studentName && slot.studentId === prev[i]?.studentId)
          return same ? prev : next
        })
      }
      setError(null)
      setReview(null)
      setConfirmed(null)
    }
  }, [selectedBus.id, isBusOnly, requestedCount])
  const busLockedByCapacity = isBusOnly && bookingSettings.lock_full_buses === true && availableSeats <= 0
  const busLockedBySchedule = false
  const canReduceToFit = isBusOnly && availableSeats >= 1 && requestedCount > availableSeats
  const eligibleBuses = busOptions.filter((b) => b.id !== selectedBus.id && b.isOpen && !b.isFull && b.available >= requestedCount)

  const ready =
    isBusOnly
      ? !exceedsCapacity && !busLockedByCapacity && !busLockedBySchedule && requestedCount >= 1
      : bookingMode === 'single'
        ? selectedSeats.length === 1
        : bookingMode === 'couple'
          ? selectedSeats.length === 2
          : selectedSeats.length >= groupMin && selectedSeats.length <= Math.max(groupMin, groupMax)
  const remaining =
    isBusOnly
      ? 0
      : bookingMode === 'group'
        ? Math.max(0, groupMin - selectedSeats.length)
        : (bookingMode === 'single' ? 1 : 2) - selectedSeats.length

  const updateSlotField = (slotIndex: number, field: 'studentName' | 'studentId', value: string) => {
    if (isBusOnly) {
      setBusOnlySlots((prev) => prev.map((s) => (s.slotIndex === slotIndex ? { ...s, [field]: value } : s)))
      setError(null)
      setReview(null)
      setConfirmed(null)
      return
    }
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

    const sourceSlots = isBusOnly
      ? busOnlySlots.map((s, i) => ({ seatCode: `AUTO-${i + 1}`, studentName: s.studentName, studentId: s.studentId }))
      : slots.filter((s): s is PassengerSlot & { seatCode: string } => Boolean(s.seatCode)).map((s) => ({ seatCode: s.seatCode, studentName: s.studentName, studentId: s.studentId }))

    const fields = sourceSlots.map((s) => ({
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

    if (bookingMode === 'group' && (fields.length < groupMin || fields.length > Math.max(groupMin, groupMax))) {
      setError({
        key: signature,
        message: `Group bookings must include ${groupMin} to ${Math.max(groupMin, groupMax)} seats on this bus.`,
      })
      return
    }

    if (isBusOnly && exceedsCapacity) {
      setError({ key: signature, message: isBusOnly ? `Only ${availableSeats} spot${availableSeats === 1 ? '' : 's'} remain on this bus. Reduce the passenger count or switch to another bus.` : `Only ${availableSeats} seat${availableSeats === 1 ? '' : 's'} remain on this bus. Reduce the seat count or switch to another bus.` })
      return
    }

    setError(null)
    setReview({ key: signature, busName: formatBusLabel(selectedBus), fields })
  }

  const handleConfirm = async () => {
    if (!visibleReview || submitting || submitCooldown) return

    const passengerFields = visibleReview.fields.map((field) => ({
      student_id: field.id,
      student_name: field.name,
    }))

    setSubmitting(true)
    setError(null)

    let lastConflictMessage = ''
    let bookingGroupId: unknown = null
    let bookedSeatCodes: string[] = []

    const maxAttempts = isBusOnly ? MAX_AUTO_PICK_RETRIES : 1
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      let seats: SeatBookingInput[]

      if (isBusOnly) {
        const { data: freshRows, error: freshError } = await supabase
          .from('public_reservations')
          .select('bus_id, seat_code')
          .eq('bus_id', selectedBus.id)
        if (freshError) {
          setSubmitting(false)
          setError({ key: signature, message: freshError.message })
          startSubmitCooldown()
          return
        }
        const reserved = new Set<string>(((freshRows ?? []) as ReservationRow[]).map((r) => r.seat_code))
        const pick = pickRandomSeats(selectedBus, reserved, passengerFields.length, bookingMode)
        if ('error' in pick) {
          setSubmitting(false)
          setError({ key: signature, message: pick.error })
          startSubmitCooldown()
          void onRefetch()
          return
        }
        seats = pick.seats.map((seatCode, i) => ({
          seat_code: seatCode,
          student_id: passengerFields[i].student_id,
          student_name: passengerFields[i].student_name,
        }))
      } else {
        seats = visibleReview.fields.map((field) => ({
          seat_code: field.seat,
          student_id: field.id,
          student_name: field.name,
        }))
      }

      const { data, error: rpcError } = await supabase.rpc('book_seats', {
        p_bus_id: selectedBus.id,
        p_seats: seats,
        p_booking_type: bookingMode,
      })

      if (!rpcError) {
        bookingGroupId = data
        bookedSeatCodes = seats.map((s) => s.seat_code)
        break
      }

      if (isBusOnly && isSeatConflictMessage(rpcError.message) && attempt < maxAttempts - 1) {
        lastConflictMessage = rpcError.message
        continue
      }

      setSubmitting(false)
      const conflict = isSeatConflictMessage(rpcError.message)
      setError({
        key: signature,
        message: conflict
          ? isBusOnly
            ? `Some seats were just taken by another student. We retried automatically, but this bus is changing fast. Please try again.`
            : 'One or more selected seats were just booked by someone else. Pick another available seat for the highlighted passenger(s).'
          : rpcError.message,
      })
      startSubmitCooldown()
      if (conflict) {
        setReview(null)
        if (!isBusOnly) await onRefetch()
        else void onRefetch()
      } else {
        void onRefetch()
      }
      if (lastConflictMessage) void lastConflictMessage
      return
    }

    setSubmitting(false)

    if (bookedSeatCodes.length === 0) {
      setError({ key: signature, message: 'Could not complete this booking. Please try again.' })
      startSubmitCooldown()
      return
    }

    clearSubmitCooldown()
    setReview(null)
    setError(null)
    // Reset form inputs after a successful reservation so no submitted details linger.
    const resetCount = bookingMode === 'single' ? 1 : bookingMode === 'couple' ? 2 : Math.min(Math.max(groupMin, groupCount), effectiveGroupMax)
    setSlots(Array.from({ length: resetCount }, (_, i) => ({ slotIndex: i, seatCode: null, studentName: '', studentId: '' })))
    setBusOnlySlots(Array.from({ length: resetCount }, (_, i) => ({ slotIndex: i, studentName: '', studentId: '' })))
    setHoneypot('')
    onDraftDirtyChange?.(false)
    setConfirmed({
      busName: selectedBus.name,
      busDisplayName: selectedBus.display_name ?? undefined,
      registrationNumber: hasRealRegistration(selectedBus.registration_number) ? selectedBus.registration_number?.trim() : undefined,
      busAccentHex: selectedBus.accent_color,
      bookingType:
        bookingMode === 'group' ? 'Group' : bookingMode === 'couple' ? 'Couple' : 'Single',
      bookingGroupId: typeof bookingGroupId === 'string' ? bookingGroupId : undefined,
      seats: passengerFields.map((field, index) => ({
        seatCode: bookedSeatCodes[index],
        studentName: field.student_name,
        studentId: field.student_id,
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
{formatBusLabel(selectedBus)}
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
            {isBusOnly
              ? 'Some spots on this bus were just taken by another student. Please try confirming again.'
              : 'One of your selected seats was just taken by another student. Please choose another available seat.'}
          </span>
        </div>
      )}

      {visibleConfirmation ? (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-5 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-teal-400" />
          <h3 className="mt-3 text-sm font-semibold text-teal-100">
            {isV0Mode ? `Seats confirmed on ${formatBusLabel({ name: visibleConfirmation.busName, display_name: visibleConfirmation.busDisplayName })}` : `Reservation confirmed on ${formatBusLabel({ name: visibleConfirmation.busName, display_name: visibleConfirmation.busDisplayName })}`}
          </h3>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {isV0Mode ? (
              visibleConfirmation.seats.map((seat) => (
                <span key={seat.seatCode} className="rounded-md bg-teal-500 px-2.5 py-1 text-xs font-bold text-slate-950">
                  {seat.seatCode}
                </span>
              ))
            ) : (
              <span className="rounded-md border border-teal-500/30 bg-teal-500/10 px-3 py-1.5 text-xs font-medium text-teal-200">
                {visibleConfirmation.bookingType} reservation • {visibleConfirmation.seats.length} passenger{visibleConfirmation.seats.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <p className="mt-3 text-xs text-teal-200/70">
            {isV0Mode
              ? 'Your seats are reserved. Use "My Booking / Check Seat" to look them up anytime.'
              : 'Your reservation is confirmed. Use "My Booking / Check Reservation" to look it up anytime.'}
          </p>
          <div role="note" className="mt-4 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-left text-[11px] leading-relaxed text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span>{EXPRESSWAY_SAFETY_NOTICE}</span>
          </div>
          {visibleConfirmation.bookingType === 'Group' ? (
            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() =>
                  generateGroupReceiptPng({
                    ...visibleConfirmation,
                    groupLeaderName: visibleConfirmation.seats[0]?.studentName,
                    isV0Mode,
                    hideSeatNumbers: !isV0Mode,
                  })
                }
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
                        isV0Mode,
                        hideSeatNumbers: !isV0Mode,
                      })
                    }
                    className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[11px] text-teal-300 transition hover:bg-teal-500/10"
                  >
                    <span className="truncate">
                      {index === 0 ? 'Leader' : `Member ${index + 1}`}: {seat.studentName}{isV0Mode ? ` (${seat.seatCode})` : ''}
                    </span>
                    <Download className="h-3.5 w-3.5 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => downloadReceipt({ ...visibleConfirmation, isV0Mode, hideSeatNumbers: !isV0Mode })}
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
            {isBusOnly ? 'Make another reservation' : 'Book another seat'}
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
              {(!isBusOnly || isV0Mode) && (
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
              )}
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-slate-500">
                  Student Details
                </dt>
                <dd className="mt-1 space-y-2">
                  {visibleReview.fields.map((field, index) => (
                    <div
                      key={field.seat || `${field.id}-${index}`}
                      className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
                    >
                      <p className="text-xs font-medium text-slate-200">
                        {visibleReview.fields.length > 1 ? `Student ${index + 1}` : 'Passenger'}
                        {!isBusOnly ? ` — Seat ${field.seat}` : ''}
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
              {isBusOnly
                ? 'Changes after booking require organizer assistance. Please check every detail before confirming your bus reservation.'
                : 'Changes after booking require organizer assistance. Please check every detail before locking your seat.'}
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
                ? 'Reserving the bus…'
                : submitCooldown
                  ? 'Retry available in 3s…'
                  : 'Confirm Bus Selection'}
            </button>
          </div>
        </div>
      ) : !ready && !isBusOnly && slots.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/50 p-5 text-center">
          <Ticket className="mx-auto h-7 w-7 text-teal-400/80" />
          <h3 className="mt-3 text-sm font-medium text-slate-200">
            {remaining === 0 ? 'No seats selected' : `${remaining} more seat${remaining > 1 ? 's' : ''} to select`}
          </h3>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            {bookingMode === 'single'
              ? 'Click any available seat on the bus map, then fill in your details here.'
              : bookingMode === 'couple'
                ? selectedSeats.length === 1
                  ? `Seat ${selectedSeats[0]} is selected. Click one of the pulsing adjacent seats in the same row to complete your pair.`
                  : 'Click two adjacent available seats in the same row to start a couple booking.'
                : `Select any ${groupMin}-${Math.max(groupMin, groupMax)} available seats on this bus. Selected: ${selectedSeats.length} seats (minimum ${groupMin}).`}
          </p>
        </div>
      ) : (
        <form onSubmit={handleReview} className="space-y-5">
          <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden opacity-0">
            <label>
              Website
              <input type="text" name="website" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(event) => setHoneypot(event.target.value)} />
            </label>
          </div>

          {isBusOnly ? (
            <div className="space-y-4">
              <div>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Booking type</p>
                <div className="inline-flex flex-wrap rounded-xl border border-slate-800 bg-slate-950/60 p-1">
                  {(['single', 'couple', 'group'] as const).map((mode) => {
                    const groupLabel = bookingSettings.group_max_seats === null
                      ? (isBusOnly ? `Group (${groupMin}+ Passengers)` : `Group (${groupMin}+ Seats)`)
                      : (isBusOnly ? `Group (${groupMin}-${effectiveGroupMax} Passengers)` : `Group (${groupMin}-${effectiveGroupMax} Seats)`)
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          onSetBookingMode?.(mode)
                          setError(null)
                          setReview(null)
                          setConfirmed(null)
                        }}
                        className={`rounded-lg px-3 py-2 text-xs font-medium transition ${bookingMode === mode ? 'bg-teal-500 text-slate-950' : 'text-slate-400 hover:text-teal-300'}`}
                      >
                        {mode === 'single' ? 'Single' : mode === 'couple' ? 'Couple' : groupLabel}
                      </button>
                    )
                  })}
                </div>
              </div>

              {bookingMode === 'group' && (
                <label className="block">
                  <span className="mb-1 block text-xs text-slate-400">{isBusOnly ? 'Number of passengers' : 'How many seats?'}</span>
                  <input
                    type="number"
                    min={groupMin}
                    max={effectiveGroupMax}
                    value={Math.min(Math.max(groupMin, groupCount), effectiveGroupMax)}
                    onChange={(e) => {
                      const n = Math.trunc(Number(e.target.value || groupMin))
                      const clamped = Math.max(groupMin, Math.min(effectiveGroupMax, n))
                      setGroupCount(clamped)
                      onSetGroupCount?.(clamped)
                      setError(null)
                      setReview(null)
                    }}
                    className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-teal-500 focus:outline-none"
                  />
                  <span className="mt-1 block text-[10px] text-slate-500">
                    {bookingSettings.group_max_seats === null
                      ? (isBusOnly ? `${groupMin}+ passengers (up to ${availableSeats} spots available on this bus)` : `${groupMin}+ seats (up to ${availableSeats} available on this bus)`)
                      : (isBusOnly ? `${groupMin} to ${effectiveGroupMax} passengers on this bus` : `${groupMin} to ${effectiveGroupMax} seats on this bus`)}
                  </span>
                </label>
              )}

              <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2 text-[11px] text-slate-400">
                {bookingMode === 'couple'
                  ? (isBusOnly ? 'Couple reservations are for 2 passengers traveling together.' : 'Couple reservations are for 2 passengers traveling together in adjacent seats.')
                  : bookingMode === 'group'
                    ? `Group reservations are for ${groupMin} or more passengers on the same bus.`
                    : 'Single reservations are for 1 passenger.'}
              </div>

              {exceedsCapacity && (
                <div role="alert" className="rounded-xl border border-amber-500/60 bg-amber-950/40 p-3 text-xs text-amber-200">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <div>
                      <p className="font-medium">
                        Not enough spots on {formatBusLabel(selectedBus)}. You requested {requestedCount} passenger{requestedCount === 1 ? '' : 's'}, but only {availableSeats} spot{availableSeats === 1 ? '' : 's'} remain{availableSeats === 1 ? 's' : ''}.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {canReduceToFit && (
                          <button
                            type="button"
                            onClick={() => {
                              const fit = Math.max(1, availableSeats)
                              if (fit === 1) { onSetBookingMode?.('single') }
                              else { onSetBookingMode?.('group'); setGroupCount(fit); onSetGroupCount?.(fit) }
                              setError(null); setReview(null)
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/10 px-3 py-1.5 font-medium text-amber-100 hover:bg-amber-500/20"
                          >
                            <MinusCircle className="h-3.5 w-3.5" />
                            Reduce to {availableSeats} passenger{availableSeats === 1 ? '' : 's'}
                          </button>
                        )}
                        {eligibleBuses.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {eligibleBuses.slice(0, 3).map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => { onSwitchBus?.(b.id); setError(null); setReview(null) }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/40 bg-teal-500/10 px-3 py-1.5 font-medium text-teal-200 hover:bg-teal-500/20"
                              >
                                <ArrowRightLeft className="h-3.5 w-3.5" />
                                Switch to {b.name} ({b.available} left)
                              </button>
                            ))}
                          </div>
                        )}
                        {eligibleBuses.length === 0 && !canReduceToFit && (
                          <span className="text-amber-200/80">No other bus has enough spots right now.</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                {bookingMode === 'group' ? (
                  <>Selected: <span className="font-semibold text-teal-300">{selectedSeats.length} seats (minimum {groupMin})</span></>
                ) : (
                  <>Seats: <span className="font-semibold text-teal-300">{selectedSeats.length > 0 ? selectedSeats.join(' & ') : 'none — pick a new seat'}</span></>
                )}
              </p>
              <BookingTypeBadge bookingType={bookingMode} compact />
            </div>
          )}

          {!isBusOnly && !ready && (
            <div role="note" className="rounded-lg border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
              {hasConflictedSlot ? 'A selected seat was taken. Pick a new available seat for each highlighted passenger to continue.' : `Select ${remaining} more seat${remaining === 1 ? '' : 's'} to continue.`}
            </div>
          )}

          {visibleError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-900/60 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{visibleError}</span>
            </div>
          )}

          <div className={bookingMode === 'group' ? 'max-h-[22rem] space-y-3 overflow-y-auto pr-1' : 'space-y-3'}>
          {(isBusOnly ? busOnlySlots.map((s, index) => ({ slotIndex: s.slotIndex, seatCode: null as string | null, studentName: s.studentName, studentId: s.studentId, conflictError: undefined as string | undefined, displayIndex: index })) : slots.map((s, index) => ({ ...s, displayIndex: index }))).map((slot) => {
            const index = slot.displayIndex
            const conflicted = !isBusOnly && slot.seatCode === null
            const seat = slot.seatCode
            return (
            <div key={slot.slotIndex} className={`rounded-xl border p-4 ${conflicted ? 'border-amber-500/70 bg-amber-950/30' : 'border-slate-800 bg-slate-950/60'}`}>
              <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-400">
                {isBusOnly
                  ? bookingMode === 'single'
                    ? 'Passenger'
                    : bookingMode === 'couple'
                      ? `Student ${index + 1}`
                      : index === 0
                        ? 'Group Leader (Passenger 1)'
                        : `Passenger ${index + 1}`
                  : conflicted
                    ? `Passenger ${index + 1} — Seat unassigned`
                    : bookingMode === 'single'
                      ? `Seat ${seat}`
                      : bookingMode === 'couple'
                        ? `Student ${index + 1} — Seat ${seat}`
                        : index === 0
                          ? `Group Leader (Passenger 1) — Seat ${seat}`
                          : `Passenger ${index + 1} — Seat ${seat}`}
              </p>
              {!isBusOnly && conflicted && slot.conflictError && (
                <p className="mb-3 rounded-md border border-amber-500/40 bg-amber-950/40 px-2.5 py-2 text-[11px] text-amber-200">{slot.conflictError}</p>
              )}
              <div className="space-y-3">
                <label className="block">
                  <span className="mb-1 block text-xs text-slate-400">Student Full Name</span>
                  <input type="text" value={slot.studentName} onChange={(event) => updateSlotField(slot.slotIndex, 'studentName', event.target.value)} placeholder="e.g. Amara Perera" autoComplete="off" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40" />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-slate-400">Index Number</span>
                  <input type="text" value={slot.studentId} onChange={(event) => updateSlotField(slot.slotIndex, 'studentId', event.target.value.trim().toUpperCase())} placeholder="e.g. 240000X" autoComplete="off" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-medium uppercase tracking-wide text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40" />
                  <span className="mt-1 block text-[10px] text-slate-500">Format: 6 digits then a letter (e.g. 240000X)</span>
                </label>
              </div>
            </div>
            )
          })}
          </div>

          <button type="submit" disabled={submitting || !ready || (isBusOnly && exceedsCapacity)} className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60">
            Review Booking
          </button>
        </form>
      )}
    </aside>
  )
}