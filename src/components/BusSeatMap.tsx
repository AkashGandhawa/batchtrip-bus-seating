import { useMemo, useState } from 'react'
import { Crown, Disc3, DoorOpen, Eye, EyeOff, HeartHandshake, Link2, Lock, Shield, Users, X } from 'lucide-react'
import type { BookingType, Bus, PublicReservation } from '../types/bus'
import { getRowSeatBlocks, isSeatDisabled, normalizeSeatStatus } from '../lib/seatLayout'
import BookingTypeBadge from './BookingTypeBadge'

type BusSeatMapProps = {
  bus: Bus
  bookedSeatsByCode: Record<string, PublicReservation>
  bookingMode: BookingType
  selectedSeats: string[]
  onSelectSeats: (seats: string[]) => void
  groupMaxSeats?: number
}

const COL_SPAN_CLASSES: Record<number, string> = {
  1: 'col-span-1',
  2: 'col-span-2',
  3: 'col-span-3',
  4: 'col-span-4',
  5: 'col-span-5',
  6: 'col-span-6',
}

const colSpanClass = (colSpan: number) =>
  COL_SPAN_CLASSES[Math.min(Math.max(colSpan, 1), 6)] ?? 'col-span-1'

const GRID_COLUMNS: Record<number, string> = {
  5: 'grid-cols-5',
  6: 'grid-cols-6',
}

const gridColumnsClass = (columns: number) => GRID_COLUMNS[columns] ?? 'grid-cols-6'

function BookingDetails({
  reservation,
  bookingType,
}: {
  reservation: PublicReservation
  bookingType: BookingType
}) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-teal-400">
        <Lock className="h-3 w-3" />
        Booking details
      </p>
      <dl className="space-y-1.5 text-[11px]">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Seat Code</dt>
          <dd className="font-semibold text-slate-100">{reservation.seat_code}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="shrink-0 text-slate-500">Student Name</dt>
          <dd className="truncate text-right text-slate-100">
            {reservation.student_name}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Booking Type</dt>
          <dd>
            <BookingTypeBadge bookingType={bookingType} compact />
          </dd>
        </div>
        {reservation.is_bus_leader === true && (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Role</dt>
            <dd>
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-400/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200">
                <Crown className="h-3 w-3" aria-hidden="true" />
                Bus Leader
              </span>
            </dd>
          </div>
        )}
      </dl>
    </div>
  )
}

export default function BusSeatMap({
  bus,
  bookedSeatsByCode,
  bookingMode,
  selectedSeats,
  onSelectSeats,
  groupMaxSeats,
}: BusSeatMapProps) {
  const [showNames, setShowNames] = useState(true)
  const [hoveredSeat, setHoveredSeat] = useState<string | null>(null)
  const [hoveredCoupleSeat, setHoveredCoupleSeat] = useState<string | null>(null)
  const [inspectedSeat, setInspectedSeat] = useState<string | null>(null)

  const seatPositions = useMemo(() => {
    const positions = new Map<string, { row: number; cell: number; disabled: boolean }>()
    bus.layout_matrix.forEach((row, rowIndex) => {
      row.forEach((cell, cellIndex) => {
        if (cell.type === 'seat' && cell.seatCode) {
          positions.set(cell.seatCode, {
            row: rowIndex,
            cell: cellIndex,
            disabled: isSeatDisabled(cell),
          })
        }
      })
    })
    return positions
  }, [bus.layout_matrix])

  const groupSizes = useMemo(() => {
    const counts = new Map<string, number>()
    for (const reservation of Object.values(bookedSeatsByCode)) {
      counts.set(
        reservation.booking_group_id,
        (counts.get(reservation.booking_group_id) ?? 0) + 1,
      )
    }
    return counts
  }, [bookedSeatsByCode])

  const bookingTypeFor = (reservation: PublicReservation): BookingType =>
    reservation.booking_type ??
    ((groupSizes.get(reservation.booking_group_id) ?? 0) > 1 ? 'couple' : 'single')

  const findAdjacentPartner = (seatCode: string) => {
    const origin = seatPositions.get(seatCode)
    if (!origin || origin.disabled) return null
    const originRow = bus.layout_matrix[origin.row] ?? []
    const blocks = getRowSeatBlocks(originRow, origin.row)
    const originBlock = blocks.find(
      (block) => origin.cell >= block.startCell && origin.cell <= block.endCell,
    )
    if (!originBlock || originBlock.status !== 'active') return null

    let left: string | null = null
    let right: string | null = null
    for (const [code, pos] of seatPositions) {
      if (code === seatCode || bookedSeatsByCode[code] || pos.disabled) continue
      if (pos.row !== origin.row) continue
      if (pos.cell < originBlock.startCell || pos.cell > originBlock.endCell) continue
      if (pos.cell === origin.cell - 1) left = code
      if (pos.cell === origin.cell + 1) right = code
    }
    if (left && right) return left
    return left ?? right
  }

  const validPartnerSeats = useMemo(() => {
    const partners = new Set<string>()
    if (bookingMode !== 'couple' || selectedSeats.length !== 1) return partners

    const first = selectedSeats[0]
    const origin = seatPositions.get(first)
    if (!origin || origin.disabled) return partners

    const originRow = bus.layout_matrix[origin.row] ?? []
    const blocks = getRowSeatBlocks(originRow, origin.row)
    const originBlock = blocks.find(
      (block) => origin.cell >= block.startCell && origin.cell <= block.endCell,
    )
    if (!originBlock || originBlock.status !== 'active') return partners

    for (const [seatCode, position] of seatPositions) {
      if (seatCode === first || bookedSeatsByCode[seatCode] || position.disabled) continue
      if (
        position.row === origin.row &&
        Math.abs(position.cell - origin.cell) === 1 &&
        position.cell >= originBlock.startCell &&
        position.cell <= originBlock.endCell
      ) {
        partners.add(seatCode)
      }
    }
    return partners
  }, [bookingMode, selectedSeats, bookedSeatsByCode, seatPositions, bus.layout_matrix])

  const preferredPartnerSeats = validPartnerSeats

  const coupleHoverPreview = useMemo(() => {
    const preview = new Set<string>()
    if (bookingMode !== 'couple' || selectedSeats.length !== 0 || !hoveredCoupleSeat) return preview
    const partner = findAdjacentPartner(hoveredCoupleSeat)
    if (!partner) return preview
    preview.add(hoveredCoupleSeat)
    preview.add(partner)
    return preview
  }, [bookingMode, selectedSeats.length, hoveredCoupleSeat, seatPositions, bookedSeatsByCode, bus.layout_matrix])

  const coupleIsolatedSeats = useMemo(() => {
    const isolated = new Set<string>()
    if (bookingMode !== 'couple' || selectedSeats.length !== 0) return isolated
    for (const [code, pos] of seatPositions) {
      if (pos.disabled || bookedSeatsByCode[code]) continue
      if (!findAdjacentPartner(code)) isolated.add(code)
    }
    return isolated
  }, [bookingMode, selectedSeats.length, seatPositions, bookedSeatsByCode, bus.layout_matrix])

  const tooltipSeat = inspectedSeat ?? hoveredSeat
  const tooltipReservation = tooltipSeat ? bookedSeatsByCode[tooltipSeat] : undefined
  const inspectedReservation = inspectedSeat
    ? bookedSeatsByCode[inspectedSeat]
    : undefined

  const handleSeatClick = (seatCode: string) => {
    const seat = seatPositions.get(seatCode)
    if (seat?.disabled) return

    if (bookedSeatsByCode[seatCode]) {
      setInspectedSeat(seatCode)
      return
    }

    if (bookingMode === 'single') {
      onSelectSeats(selectedSeats[0] === seatCode ? [] : [seatCode])
      return
    }

    if (bookingMode === 'group') {
      if (selectedSeats.includes(seatCode)) {
        onSelectSeats(selectedSeats.filter((seat) => seat !== seatCode))
        return
      }
      if (typeof groupMaxSeats === 'number' && selectedSeats.length >= groupMaxSeats) return
      onSelectSeats([...selectedSeats, seatCode])
      return
    }

    if (selectedSeats.length === 1) {
      const first = selectedSeats[0]
      if (first === seatCode) {
        onSelectSeats([])
        return
      }
      if (validPartnerSeats.has(seatCode)) {
        const origin = seatPositions.get(first)
        const partner = seatPositions.get(seatCode)
        if (origin && partner && origin.cell > partner.cell) {
          onSelectSeats([seatCode, first])
        } else {
          onSelectSeats([first, seatCode])
        }
        return
      }
    }

    onSelectSeats([seatCode])
  }

  const legendItems = [
    { label: 'Available', swatch: 'border-slate-600 bg-slate-800' },
    { label: 'Selected', swatch: 'border-teal-400 bg-teal-500' },
    { label: 'Booked (Single)', swatch: 'border-rose-500/45 bg-rose-950/60' },
    { label: 'Booked (Couple)', swatch: 'border-rose-400/70 bg-rose-900/75' },
    { label: 'Booked (Group)', swatch: 'border-red-400/80 bg-red-950/85' },
    { label: 'Backup / Luggage', swatch: 'border-amber-900/50 bg-amber-950/40' },
    ...(bookingMode === 'couple'
      ? [
          {
            label: 'Pair Preview / Partner',
            swatch: 'border-2 border-teal-400/90 bg-teal-500/20',
          },
        ]
      : []),
  ]

  return (
    <div className="w-full">
      <div className="mb-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11px] text-slate-400">
        {legendItems.map((item) => (
          <span key={item.label} className="inline-flex items-center gap-2">
            <span className={`h-3.5 w-3.5 rounded border ${item.swatch}`} />
            {item.label}
          </span>
        ))}
        <button
          type="button"
          onClick={() => setShowNames((current) => !current)}
          aria-pressed={showNames}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 transition hover:border-teal-500/50 hover:text-teal-300"
        >
          {showNames ? (
            <Eye className="h-3.5 w-3.5 text-teal-400" />
          ) : (
            <EyeOff className="h-3.5 w-3.5" />
          )}
          {showNames ? 'Hide Passenger Names' : 'Show Passenger Names'}
        </button>
      </div>

      <div className="rounded-3xl border border-slate-800 bg-slate-950 p-4 shadow-2xl shadow-black/40 sm:p-6">
        <div className="mx-auto flex max-w-xl flex-col gap-2">
          {bus.layout_matrix.map((row, rowIndex) => (
            <div
              key={rowIndex}
              className={`${gridColumnsClass(
                row.reduce((total, cell) => total + cell.colSpan, 0),
              )} grid gap-2`}
              style={{
                gridTemplateColumns: `repeat(${row.reduce(
                  (total, cell) => total + cell.colSpan,
                  0,
                )}, minmax(0, 1fr))`,
              }}
            >
              {row.map((cell, cellIndex) => {
                const key = `${rowIndex}-${cellIndex}`
                const span = colSpanClass(cell.colSpan)

                if (cell.type === 'aisle') {
                  return (
                    <div
                      key={key}
                      className={`${span} min-h-12`}
                      aria-hidden="true"
                    />
                  )
                }

                if (cell.type === 'door') {
                  return (
                    <div
                      key={key}
                      className={`${span} flex min-h-12 items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700/70 bg-slate-900/60 px-2 text-[10px] font-medium uppercase tracking-wide text-slate-400 sm:text-[11px]`}
                    >
                      <DoorOpen className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{cell.label ?? 'Door'}</span>
                    </div>
                  )
                }

                if (cell.type === 'driver') {
                  return (
                    <div
                      key={key}
                      className={`${span} flex min-h-12 items-center justify-center gap-2 rounded-lg border border-teal-900/40 bg-teal-950/20 px-2 text-[10px] font-medium uppercase tracking-wide text-teal-300/80 sm:text-[11px]`}
                    >
                      <Disc3 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{cell.label ?? 'Driver'}</span>
                    </div>
                  )
                }

                const seatCode = cell.seatCode
                if (!seatCode) {
                  return <div key={key} className={`${span} min-h-12`} />
                }

                const reservation = bookedSeatsByCode[seatCode]
                const isBooked = Boolean(reservation)
                const isSelected = selectedSeats.includes(seatCode)
                const isValidPartner = validPartnerSeats.has(seatCode)
                const isPreferredPartner = preferredPartnerSeats.has(seatCode)
                const disabledStatus = normalizeSeatStatus(cell)
                const isDisabled = disabledStatus !== 'active'
                const isCouplePairSelected = bookingMode === 'couple' && selectedSeats.length === 2 && isSelected
                const isCoupleHoverPreview = coupleHoverPreview.has(seatCode) && !isSelected && !isBooked && !isDisabled
                const isCoupleIsolated = coupleIsolatedSeats.has(seatCode) && !isSelected && !isBooked && !isDisabled
                const bookedType = reservation ? bookingTypeFor(reservation) : 'single'
                const bookedTone =
                  bookedType === 'group'
                    ? 'cursor-help border-red-400/80 bg-red-950/85 text-red-100'
                    : bookedType === 'couple'
                      ? 'cursor-help border-rose-400/70 bg-rose-900/75 text-rose-100'
                      : 'cursor-help border-rose-500/45 bg-rose-950/60 text-rose-200'

                return (
                  <div
                    key={key}
                    className={`${span} relative ${tooltipSeat === seatCode ? 'z-30' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSeatClick(seatCode)}
                      onMouseEnter={() => {
                        if (isBooked) setHoveredSeat(seatCode)
                        if (bookingMode === 'couple' && !isBooked && !isDisabled) setHoveredCoupleSeat(seatCode)
                      }}
                      onMouseLeave={() => {
                        setHoveredSeat((current) => (current === seatCode ? null : current))
                        setHoveredCoupleSeat((current) => (current === seatCode ? null : current))
                      }}
                      onFocus={() => {
                        if (isBooked) setHoveredSeat(seatCode)
                        if (bookingMode === 'couple' && !isBooked && !isDisabled) setHoveredCoupleSeat(seatCode)
                      }}
                      onBlur={() => {
                        setHoveredSeat((current) => (current === seatCode ? null : current))
                        setHoveredCoupleSeat((current) => (current === seatCode ? null : current))
                      }}
                      disabled={(isDisabled && !isBooked) || (isCoupleIsolated && !isSelected)}
                      aria-label={
                        isBooked
                          ? `Seat ${seatCode} is booked${reservation?.is_bus_leader === true ? ' for the bus leader' : ''}. View booking details`
                          : isDisabled
                            ? `Seat ${seatCode} is reserved for backup or luggage`
                            : isCoupleIsolated
                              ? `Seat ${seatCode}. No adjacent available partner seat in this row`
                              : isValidPartner
                                ? `Seat ${seatCode}. Eligible partner seat for couple booking`
                                : isCoupleHoverPreview
                                  ? `Seat ${seatCode}. Couple pair preview`
                                  : `Seat ${seatCode}`
                      }
                      aria-pressed={isSelected}
                      title={
                        isBooked
                          ? undefined
                          : isDisabled
                            ? `${seatCode} · Reserved for backup or luggage`
                            : isCoupleIsolated
                              ? `${seatCode} · No adjacent available partner seat`
                              : isValidPartner
                                ? `Select ${seatCode} as partner seat`
                                : isCoupleHoverPreview
                                  ? `Couple pair preview: ${seatCode}`
                                  : `Seat ${seatCode}`
                      }
                      className={`relative flex h-12 w-full min-w-0 flex-col items-center justify-center overflow-hidden rounded-lg border text-[11px] font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 ${
                        isBooked
                          ? bookedTone
                          : isDisabled
                            ? 'cursor-not-allowed border-amber-900/50 bg-amber-950/35 text-amber-300/80'
                            : isSelected
                              ? 'border-teal-400 bg-teal-500 text-slate-950 shadow-lg shadow-teal-500/25'
                              : isCoupleIsolated
                                ? 'cursor-not-allowed border-slate-700/60 bg-slate-800/50 text-slate-500 opacity-50'
                                : isValidPartner
                                  ? 'border-2 border-teal-400/90 bg-teal-500/20 text-teal-100 shadow-[0_0_12px_rgba(45,212,191,0.28)]'
                                  : isCoupleHoverPreview
                                    ? 'border-teal-400/80 bg-teal-500/15 text-teal-100'
                                    : 'border-slate-700 bg-slate-800 text-slate-300 hover:border-teal-500/60 hover:bg-teal-500/20 hover:text-teal-200'
                      }`}
                    >
                      {isBooked ? (
                        <>
                          <Lock className="absolute right-1 top-1 h-3 w-3 opacity-55" aria-hidden="true" />
                          {bookedType === 'couple' && (
                            <HeartHandshake className="absolute left-1 top-1 h-3 w-3 text-rose-200/70" aria-hidden="true" />
                          )}
                          {bookedType === 'group' && (
                            <Users className="absolute left-1 top-1 h-3 w-3 text-red-200/70" aria-hidden="true" />
                          )}
                          {reservation?.is_bus_leader === true && (
                            <Crown className="absolute bottom-1 right-1 h-3 w-3 text-amber-300" aria-hidden="true" />
                          )}
                          <span className="leading-none">{seatCode}</span>
                          {showNames && reservation && (
                            <span className="mt-1 max-w-full truncate text-[10px] font-normal leading-none opacity-70">
                              {reservation.student_name.split(' ')[0]}
                            </span>
                          )}
                        </>
                      ) : isDisabled ? (
                        <>
                          <Shield className="mb-0.5 h-3 w-3 opacity-80" aria-hidden="true" />
                          <span className="leading-none">{seatCode}</span>
                          <span className="mt-0.5 max-w-full truncate text-[9px] font-medium uppercase tracking-wide leading-none opacity-80">
                            Backup
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="truncate leading-none">{seatCode}</span>
                          {isValidPartner && !isSelected && (
                            <span className="mt-0.5 inline-flex items-center gap-0.5 rounded bg-teal-400/20 px-1 py-px text-[8px] font-bold uppercase tracking-wide text-teal-200">
                              <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
                              Pair
                            </span>
                          )}
                          {isCoupleHoverPreview && !isValidPartner && (
                            <span className="mt-0.5 inline-flex items-center gap-0.5 rounded bg-teal-400/15 px-1 py-px text-[8px] font-bold uppercase tracking-wide text-teal-200/90">
                              <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
                              Pair
                            </span>
                          )}
                          {isCouplePairSelected && (
                            <span className="mt-0.5 inline-flex items-center gap-0.5 rounded bg-slate-950/20 px-1 py-px text-[8px] font-bold uppercase tracking-wide text-slate-950/80">
                              <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
                              Paired
                            </span>
                          )}
                        </>
                      )}
                      {isValidPartner && !isSelected && !isDisabled && (
                        <span
                          className={`pointer-events-none absolute inset-0 animate-pulse rounded-lg ring-2 ${isPreferredPartner ? 'ring-teal-400/70' : 'ring-teal-400/35'}`}
                          aria-hidden="true"
                        />
                      )}
                    </button>

                    {isBooked && tooltipSeat === seatCode && tooltipReservation && (
                      <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden w-56 -translate-x-1/2 rounded-xl border border-slate-700 bg-slate-900 p-3 text-left shadow-2xl shadow-black/60 lg:block">
                        <BookingDetails reservation={tooltipReservation} bookingType={bookedType} />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>

      {inspectedSeat && inspectedReservation && (
        <div className="mt-4 rounded-xl border border-teal-500/30 bg-teal-500/10 p-4 lg:hidden">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <BookingDetails
                reservation={inspectedReservation}
                bookingType={bookingTypeFor(inspectedReservation)}
              />
            </div>
            <button
              type="button"
              aria-label="Close seat details"
              onClick={() => setInspectedSeat(null)}
              className="rounded-lg p-1 text-teal-300/70 transition hover:bg-teal-500/20 hover:text-teal-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
