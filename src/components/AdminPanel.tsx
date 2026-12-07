import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  AlertCircle,
  Check,
  Copy,
  Crown,
  Download,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  MessageSquareText,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import {
  BUS_COLORS,
  buildCustomBusTheme,
  formatBusColorLabel,
  getBusColor,
  getBusColorOption,
  nextUnusedBusColor,
  normalizeHexColor,
} from '../lib/busColors'
import {
  countBookableSeats,
  getRowSeatBlocks,
  isSeatDisabled,
  setBlockSeatStatus,
  type SeatStatus,
} from '../lib/seatLayout'
import { downloadReceipt, generateGroupReceiptPng } from '../lib/receiptGenerator'
import { openPrintableBusReport } from '../lib/printableManifest'
import { supabase } from '../lib/supabase'
import BookingTypeBadge from './BookingTypeBadge'
import BusSeatMap from './BusSeatMap'
import type { BookingType, Bus, LayoutCell, Reservation } from '../types/bus'

type AdminPanelProps = {
  onClose: () => void
  buses: Bus[]
  onRefresh: () => Promise<void>
}

type Tab = 'reservations' | 'messages' | 'builder'
type CoachMode = 'standard' | 'luxury'
type TemplateId = 'front' | 'row' | 'rear' | 'back'
type MessageId = 'launch' | 'reminder' | 'assignment'
type PageSizeSelection = 10 | 25 | 50 | 100 | 'all' | 'custom'
type SavedMessages = Partial<Record<MessageId, string>>
type EditDraft = {
  reservation: Reservation
  studentName: string
  studentId: string
  busId: string
  seatCode: string
}

const MESSAGES_STORAGE_KEY = 'batchtrip_saved_messages_v1'

type BusEditDraft = {
  id: string
  name: string
  registrationNumber: string
  displayName: string
  accentColor: string
  isActive: boolean
}

const BUS_SELECT =
  'id, name, registration_number, display_name, accent_color, layout_matrix, is_active, created_at'

// Prefer stored booking_type (supports 2-person non-adjacent groups).
// Fall back to group size only for legacy/missing booking_type values.
const bookingTypeForGroupSize = (groupSize: number): BookingType =>
  groupSize >= 3 ? 'group' : groupSize === 2 ? 'couple' : 'single'

const normalizeBookingType = (value: unknown): BookingType | null =>
  value === 'group' || value === 'couple' || value === 'single' ? value : null

const bookingTypeLabel = (type: BookingType): 'Single' | 'Couple' | 'Group' =>
  type === 'group' ? 'Group' : type === 'couple' ? 'Couple' : 'Single'

type BusColorPickerProps = {
  value: string
  onChange: (value: string) => void
}

const BusColorPicker = ({ value, onChange }: BusColorPickerProps) => {
  const preset = getBusColorOption(value)
  const customHex = normalizeHexColor(value)
  const customTheme = buildCustomBusTheme(customHex ?? '#14B8A6')
  const [customText, setCustomText] = useState(customHex ?? '#14B8A6')

  useEffect(() => {
    if (customHex) setCustomText(customHex)
  }, [customHex])

  const commitCustom = (next: string) => {
    const normalized = normalizeHexColor(next)
    if (!normalized) return
    setCustomText(normalized)
    onChange(normalized)
  }

  const handleCustomTextChange = (next: string) => {
    const trimmed = next.trim().toUpperCase()
    const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed.replace(/^#+/, '')}`
    const cleaned = `#${withHash.slice(1).replace(/[^0-9A-F]/g, '').slice(0, 6)}`
    setCustomText(cleaned)
    const normalized = normalizeHexColor(cleaned)
    if (normalized) onChange(normalized)
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {BUS_COLORS.map((color) => {
          const selected = preset?.id === color.id
          return (
            <button
              key={color.id}
              type="button"
              aria-pressed={selected}
              title={color.label}
              onClick={() => onChange(color.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] transition ${
                selected
                  ? 'border-slate-400 bg-slate-800 text-slate-100'
                  : 'border-slate-700 bg-slate-950 text-slate-400 hover:border-slate-500 hover:text-slate-200'
              }`}
            >
              <span
                aria-hidden="true"
                style={{ backgroundColor: color.value }}
                className={`h-3 w-3 rounded-full ${selected ? 'ring-2 ring-slate-100 ring-offset-1 ring-offset-slate-900' : ''}`}
              />
              {color.label}
            </button>
          )
        })}
      </div>

      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
            <input
              type="color"
              value={customHex ?? '#14B8A6'}
              onChange={(event) => commitCustom(event.target.value)}
              className="h-8 w-10 cursor-pointer rounded border border-slate-700 bg-transparent p-0.5"
              aria-label="Pick custom bus color"
            />
            Custom Color
          </label>
          <input
            type="text"
            value={customText}
            onChange={(event) => handleCustomTextChange(event.target.value)}
            onBlur={() => {
              const normalized = normalizeHexColor(customText)
              if (normalized) setCustomText(normalized)
              else if (customHex) setCustomText(customHex)
            }}
            placeholder="#RRGGBB"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs uppercase tracking-wide text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none"
            aria-label="Custom bus hex color"
          />
          {customHex && !preset && (
            <span className="text-[10px] text-teal-300">Custom hex active</span>
          )}
        </div>
        <p className="mt-2 text-[10px] text-slate-500">
          Use a preset or enter a 6-digit hex color. It is saved as uppercase <code>#RRGGBB</code>.
        </p>

        {customTheme && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Preview</span>
            <div
              style={customTheme.selectedCardStyle}
              className="relative min-w-36 overflow-hidden rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"
            >
              <span
                aria-hidden="true"
                style={customTheme.topBarStyle}
                className="absolute inset-x-0 top-0 h-1"
              />
              <span
                style={customTheme.selectedTitleStyle}
                className="flex items-center gap-2 text-[11px] font-semibold"
              >
                <span
                  aria-hidden="true"
                  style={customTheme.dotStyle}
                  className="h-2 w-2 rounded-full"
                />
                Bus Title
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

const MESSAGE_TEMPLATES: {
  id: MessageId
  label: string
  description: string
}[] = [
  {
    id: 'launch',
    label: '1 · Platform Launch & Seat Selection',
    description:
      'Announce the reservation link, the two seat modes, and the one-booking-per-index rule.',
  },
  {
    id: 'reminder',
    label: '2 · Seat Selection Reminder',
    description:
      'Nudge remaining students with live seats left and booked counts for every bus.',
  },
  {
    id: 'assignment',
    label: '3 · Final Bus Assignment & Boarding Notice',
    description:
      'Share registration numbers, display names, and accent colours for final boarding checks. {bus_leaders} inserts the assigned leaders.',
  },
]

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
      label: 'Standard 2+2 Row',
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

const countSeats = (rows: LayoutCell[][]) => countBookableSeats(rows)

const seatCodesForBus = (bus: Bus) =>
  bus.layout_matrix.flatMap((row) =>
    row
      .filter(
        (cell): cell is LayoutCell & { seatCode: string } =>
          cell.type === 'seat' && Boolean(cell.seatCode) && !isSeatDisabled(cell),
      )
      .map((cell) => cell.seatCode),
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

const accentLabel = (color?: string | null) => formatBusColorLabel(color)

const readSavedMessages = (): SavedMessages => {
  try {
    const raw = window.localStorage.getItem(MESSAGES_STORAGE_KEY)
    return raw ? (JSON.parse(raw) as SavedMessages) : {}
  } catch {
    return {}
  }
}

const copyText = async (text: string) => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const area = document.createElement('textarea')
  area.value = text
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  document.execCommand('copy')
  area.remove()
}

const buildMessages = (buses: Bus[], reservations: Reservation[]) => {
  const siteUrl = window.location.origin
  const activeBuses = buses.filter((bus) => bus.is_active)
  const activeIds = new Set(activeBuses.map((bus) => bus.id))
  const relevantReservations = reservations.filter((item) => activeIds.has(item.bus_id))
  const totalSeats = activeBuses.reduce(
    (total, bus) => total + seatCodesForBus(bus).length,
    0,
  )
  const bookedSeats = relevantReservations.length
  const availableSeats = Math.max(totalSeats - bookedSeats, 0)

  const bookedForBus = (busId: string) =>
    relevantReservations.filter((item) => item.bus_id === busId).length

  const busLines = activeBuses.map((bus) => {
    const seats = seatCodesForBus(bus).length
    const booked = bookedForBus(bus.id)
    const registration = bus.registration_number?.trim() || 'Registration pending'
    const display = bus.display_name?.trim() || bus.name
    return `• ${display} (${registration}) — ${Math.max(seats - booked, 0)}/${seats} seats available · ${booked} booked`
  })
  const busList = busLines.length > 0 ? busLines.join('\n') : '• No active buses yet.'

  const assignmentLines = activeBuses.map((bus) => {
    const seats = seatCodesForBus(bus).length
    const booked = bookedForBus(bus.id)
    const registration = bus.registration_number?.trim() || 'Registration pending'
    const display = bus.display_name?.trim() || bus.name
    return `• ${display} — Reg ${registration} · Accent ${accentLabel(bus.accent_color)} · ${booked}/${seats} seats booked`
  })
  const assignmentList =
    assignmentLines.length > 0 ? assignmentLines.join('\n') : '• No active buses yet.'

  return {
    launch: [
      '🚀 Hanthana Batch Trip — seat reservation is now open!',
      '',
      `Reserve your seat here: ${siteUrl}`,
      '',
      'Selection modes:',
      '• Single — 1 seat for 1 student.',
      '• Couple — 2 adjacent seats in the same row for 2 students.',
      '• Group — 3+ seats for a group (leader + members).',
      '',
      'Each Index Number can book only once. Please check your name and index before confirming.',
      '',
      `Live availability: ${availableSeats} seats available · ${bookedSeats} booked across ${activeBuses.length} buses.`,
      '',
      'Active buses:',
      busList,
    ].join('\n'),
    reminder: [
      '⏰ Seat selection reminder — Hanthana Batch Trip',
      '',
      `Reserve here: ${siteUrl}`,
      '',
      `Current status: ${bookedSeats} students booked · ${availableSeats} seats still available.`,
      '',
      'Remaining seats by bus:',
      busList,
      '',
      'If you have not reserved yet, open the link and choose your seat. Remaining batchmates, please do not miss your spot!',
    ].join('\n'),
    assignment: [
      '🚌 Final bus assignment & boarding notice',
      '',
      `Before departure, check the platform using your Index Number to confirm your exact bus: ${siteUrl}`,
      '',
      'Bus assignments:',
      assignmentList,
      '',
      'Assigned bus leaders:',
      '{bus_leaders}',
      '',
      `Overall: ${bookedSeats} seats booked · ${availableSeats} available.`,
      '',
      'Please travel with your assigned bus only.',
      'Reminder: wear your seat belt at all times when travelling on expressways. Safe travels!',
    ].join('\n'),
  } satisfies Record<MessageId, string>
}

export default function AdminPanel({ onClose, buses, onRefresh }: AdminPanelProps) {
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('reservations')
  const [busFilter, setBusFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [pendingCancel, setPendingCancel] = useState<Reservation | null>(null)
  const [editing, setEditing] = useState<EditDraft | null>(null)
  const [editError, setEditError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const [busName, setBusName] = useState('')
  const [coachMode, setCoachMode] = useState<CoachMode>('standard')
  const [rowKinds, setRowKinds] = useState<TemplateId[]>([])
  const [rawRows, setRawRows] = useState<LayoutCell[][]>([])
  const [defaultRearBlockStatus, setDefaultRearBlockStatus] =
    useState<SeatStatus>('active')
  const [builderError, setBuilderError] = useState<string | null>(null)
  const [createdMessage, setCreatedMessage] = useState<string | null>(null)
  const [registrationNumber, setRegistrationNumber] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [accentColor, setAccentColor] = useState<string | null>(null)
  const [builderIsActive, setBuilderIsActive] = useState(false)
  const [busEdit, setBusEdit] = useState<BusEditDraft | null>(null)
  const [busEditError, setBusEditError] = useState<string | null>(null)
  const [busLayoutDraft, setBusLayoutDraft] = useState<LayoutCell[][] | null>(null)
  const [savedMessages, setSavedMessages] = useState<SavedMessages>(readSavedMessages)
  const [copiedMessageId, setCopiedMessageId] = useState<MessageId | null>(null)
  const [messageBusFilter, setMessageBusFilter] = useState('all')
  const [adminBuses, setAdminBuses] = useState<Bus[]>(buses)
  const [adminReservations, setAdminReservations] = useState<Reservation[]>([])
  const [adminReservationsLoading, setAdminReservationsLoading] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSizeSelection, setPageSizeSelection] =
    useState<PageSizeSelection>(25)
  const [customPageSize, setCustomPageSize] = useState(15)
  const [bookingSettings, setBookingSettings] = useState({ group_min_seats: 2, group_max_seats: null as number | null })
  const [settingsMode, setSettingsMode] = useState<'full' | 'fixed'>('full')
  const [settingsFixedMax, setSettingsFixedMax] = useState(5)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null)
  const [hideSeatsInReport, setHideSeatsInReport] = useState(true)
  const [hideSeatsSaving, setHideSeatsSaving] = useState(false)
  const [purgeOpen, setPurgeOpen] = useState(false)
  const [purgeConfirmText, setPurgeConfirmText] = useState('')
  const [purgeSuccess, setPurgeSuccess] = useState<string | null>(null)

  const refreshAdminReservations = useCallback(async () => {
    const { data, error } = await supabase.from('reservations').select('*')
    if (error) {
      setActionError(error.message)
      return
    }
    setAdminReservations((data ?? []) as Reservation[])
  }, [])

  const refreshAdminBuses = useCallback(async () => {
    const { data, error } = await supabase
      .from('buses')
      .select(BUS_SELECT)
      .order('name', { ascending: true })
    if (error) {
      setActionError(error.message)
      return
    }
    setAdminBuses((data ?? []) as Bus[])
  }, [])

  const refreshBookingSettings = useCallback(async () => {
    const { data, error } = await supabase
      .from('booking_settings')
      .select('id, group_min_seats, group_max_seats, hide_seats_in_report')
      .eq('id', 1)
      .maybeSingle()
    if (error) { setActionError(error.message); return }
    const s = data ?? { id: 1, group_min_seats: 2, group_max_seats: null, hide_seats_in_report: true }
    const minSeats = Math.max(2, Math.min(10, Math.trunc(s.group_min_seats ?? 2)))
    setBookingSettings({ group_min_seats: minSeats, group_max_seats: s.group_max_seats ?? null })
    setSettingsMode(s.group_max_seats === null ? 'full' : 'fixed')
    setSettingsFixedMax(s.group_max_seats ?? 5)
    setHideSeatsInReport(s.hide_seats_in_report ?? true)
  }, [])

  useEffect(() => {
    let active = true

    const initialize = async () => {
      const { data } = await supabase.auth.getSession()
      if (!active) return
      if (!data.session) {
        setAdminReservations([])
        setAdminReservationsLoading(false)
      } else {
        setAdminReservationsLoading(true)
      }
      setSession(data.session)
      setAuthLoading(false)
    }
    void initialize()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!nextSession) {
        setAdminReservations([])
        setAdminReservationsLoading(false)
      } else {
        setAdminReservationsLoading(true)
      }
      setSession(nextSession)
      setAuthLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!session) return

    let cancelled = false

    const load = async () => {
      const [reservationsResult, busesResult, settingsResult] = await Promise.all([
        supabase.from('reservations').select('*'),
        supabase.from('buses').select(BUS_SELECT).order('name', { ascending: true }),
        supabase.from('booking_settings').select('id, group_min_seats, group_max_seats, hide_seats_in_report').eq('id', 1).maybeSingle(),
      ])
      if (cancelled) return
      if (reservationsResult.error) setActionError(reservationsResult.error.message)
      else setAdminReservations((reservationsResult.data ?? []) as Reservation[])
      if (busesResult.error) setActionError(busesResult.error.message)
      else setAdminBuses((busesResult.data ?? []) as Bus[])
      if (!settingsResult.error && settingsResult.data) {
        const s = settingsResult.data
        const minSeats = Math.max(2, Math.min(10, Math.trunc(s.group_min_seats ?? 2)))
        setBookingSettings({ group_min_seats: minSeats, group_max_seats: s.group_max_seats ?? null })
        setSettingsMode(s.group_max_seats === null ? 'full' : 'fixed')
        setSettingsFixedMax(s.group_max_seats ?? Math.max(5, minSeats))
        setHideSeatsInReport(s.hide_seats_in_report ?? true)
      }
      setAdminReservationsLoading(false)
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [session])

  useEffect(() => {
    if (!session) setAdminBuses(buses)
  }, [buses, session])

  const groupSizes = useMemo(() => {
    const counts = new Map<string, number>()
    for (const reservation of adminReservations) {
      counts.set(
        reservation.booking_group_id,
        (counts.get(reservation.booking_group_id) ?? 0) + 1,
      )
    }
    return counts
  }, [adminReservations])

  // Single source of truth for table/dialog/CSV.
  // Prefer stored booking_type (supports 2-person non-adjacent groups); fall back
  // to full-dataset group size for legacy rows missing booking_type.
  const bookingTypeFor = useCallback(
    (reservation: Reservation): BookingType =>
      normalizeBookingType((reservation as Reservation & { booking_type?: unknown }).booking_type) ??
      bookingTypeForGroupSize(groupSizes.get(reservation.booking_group_id) ?? 1),
    [groupSizes],
  )

  const busNames = useMemo(
    () => new Map(adminBuses.map((bus) => [bus.id, bus.name])),
    [adminBuses],
  )

  const busById = useMemo(
    () => new Map(adminBuses.map((bus) => [bus.id, bus])),
    [adminBuses],
  )

  const reservationsByGroup = useMemo(() => {
    const groups = new Map<string, Reservation[]>()
    for (const reservation of adminReservations) {
      const group = groups.get(reservation.booking_group_id) ?? []
      group.push(reservation)
      groups.set(reservation.booking_group_id, group)
    }
    return groups
  }, [adminReservations])

  const assignedLeadersByBus = useMemo(() => {
    const groups = new Map<string, Reservation[]>()
    for (const reservation of adminReservations) {
      if (reservation.is_bus_leader !== true) continue
      const group = groups.get(reservation.bus_id) ?? []
      group.push(reservation)
      groups.set(reservation.bus_id, group)
    }
    for (const group of groups.values()) {
      group.sort((a, b) =>
        a.seat_code.localeCompare(b.seat_code, undefined, { numeric: true }),
      )
    }
    return groups
  }, [adminReservations])

  const leaderSummaryGroups = useMemo(
    () =>
      adminBuses
        .filter((bus) => assignedLeadersByBus.has(bus.id))
        .map((bus) => ({
          bus,
          leaders: assignedLeadersByBus.get(bus.id) ?? [],
        })),
    [adminBuses, assignedLeadersByBus],
  )

  const busLeadersText = useMemo(() => {
    const leaders = adminReservations.filter(
      (reservation) =>
        reservation.is_bus_leader === true &&
        (messageBusFilter === 'all' || reservation.bus_id === messageBusFilter),
    )
    if (leaders.length === 0) return '• No bus leaders assigned yet.'

    return [...leaders]
      .sort((a, b) => {
        const busCompare = (busNames.get(a.bus_id) ?? '').localeCompare(
          busNames.get(b.bus_id) ?? '',
        )
        if (busCompare !== 0) return busCompare
        return a.seat_code.localeCompare(b.seat_code, undefined, { numeric: true })
      })
      .map((reservation) => {
        const seat = `Seat ${reservation.seat_code}`
        return messageBusFilter === 'all'
          ? `• ${busNames.get(reservation.bus_id) ?? 'Unknown Bus'} — ${reservation.student_name} (${seat})`
          : `• ${reservation.student_name} (${seat})`
      })
      .join('\n')
  }, [adminReservations, busNames, messageBusFilter])

  const resolveMessagePlaceholders = useCallback(
    (message: string) =>
      message.replace(/\{bus_leaders\}/gi, () => busLeadersText),
    [busLeadersText],
  )

  const activeBuses = useMemo(() => adminBuses.filter((bus) => bus.is_active), [adminBuses])

  const bookingsPerBus = useMemo(() => {
    const counts = new Map<string, number>()
    for (const reservation of adminReservations) {
      counts.set(reservation.bus_id, (counts.get(reservation.bus_id) ?? 0) + 1)
    }
    return counts
  }, [adminReservations])

  const normalizedSearch = search.trim().toLowerCase()
  const filteredReservations = useMemo(
    () =>
      adminReservations.filter((reservation) => {
        if (busFilter !== 'all' && reservation.bus_id !== busFilter) return false
        if (!normalizedSearch) return true
        return [reservation.student_name, reservation.student_id, reservation.seat_code].some(
          (value) => value.toLowerCase().includes(normalizedSearch),
        )
      }),
    [adminReservations, busFilter, normalizedSearch],
  )

  const totalFiltered = filteredReservations.length
  const effectivePageSize =
    pageSizeSelection === 'all'
      ? Math.max(totalFiltered, 1)
      : pageSizeSelection === 'custom'
        ? Math.max(1, Math.trunc(customPageSize))
        : pageSizeSelection
  const totalPages = Math.max(1, Math.ceil(totalFiltered / effectivePageSize))
  const safeCurrentPage = Math.min(Math.max(currentPage, 1), totalPages)
  const pageStart = (safeCurrentPage - 1) * effectivePageSize
  const pageEnd = Math.min(pageStart + effectivePageSize, totalFiltered)
  const paginatedReservations = filteredReservations.slice(pageStart, pageEnd)

  const editBus = editing ? buses.find((bus) => bus.id === editing.busId) : undefined
  const editBusOptions = editing
    ? [
        ...activeBuses,
        ...(activeBuses.some((bus) => bus.id === editing.busId)
          ? []
          : buses.filter((bus) => bus.id === editing.busId)),
      ]
    : []
  const editSeatOptions = editing
    ? Array.from(
        new Set([
          ...(editBus ? seatCodesForBus(editBus) : []).filter(
            (code) =>
              !adminReservations.some(
                (item) =>
                  item.id !== editing.reservation.id &&
                  item.bus_id === editing.busId &&
                  item.seat_code === code,
              ),
          ),
          editing.reservation.seat_code,
        ]),
      )
    : []

  const previewRows = useMemo(() => assignSeatCodes(rawRows), [rawRows])
  const builderAccentColor = accentColor ?? nextUnusedBusColor(adminBuses)
  const previewBus: Bus = {
    id: 'preview',
    name: busName.trim() || 'New Bus Preview',
    registration_number: registrationNumber.trim(),
    display_name: displayName.trim(),
    accent_color: builderAccentColor,
    layout_matrix: previewRows,
    is_active: builderIsActive,
    created_at: '',
  }

  const liveMessages = useMemo(
    () => buildMessages(adminBuses, adminReservations),
    [adminBuses, adminReservations],
  )

  const persistMessages = (next: SavedMessages) => {
    setSavedMessages(next)
    window.localStorage.setItem(MESSAGES_STORAGE_KEY, JSON.stringify(next))
  }

  const updateMessage = (id: MessageId, value: string) => {
    setCopiedMessageId(null)
    persistMessages({ ...savedMessages, [id]: value })
  }

  const resetMessage = (id: MessageId) => {
    const next = { ...savedMessages }
    delete next[id]
    setCopiedMessageId(null)
    persistMessages(next)
  }

  const handleCopyMessage = async (id: MessageId) => {
    const message = savedMessages[id] ?? liveMessages[id]
    persistMessages({ ...savedMessages, [id]: message })
    try {
      await copyText(resolveMessagePlaceholders(message))
      setCopiedMessageId(id)
    } catch {
      setCopiedMessageId(null)
    }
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

    setAdminReservationsLoading(true)
    setSession(data.session)
    setPassword('')
    setAuthLoading(false)
  }

  const handleSaveSettings = async () => {
    setSettingsSaving(true)
    setSettingsMessage(null)
    setActionError(null)
    const group_min_seats = Math.max(2, Math.min(10, Math.trunc(bookingSettings.group_min_seats || 2)))
    const group_max_seats = settingsMode === 'full' ? null : Math.max(group_min_seats, Math.trunc(settingsFixedMax || group_min_seats))
    const { error } = await supabase
      .from('booking_settings')
      .update({ group_max_seats, group_min_seats, hide_seats_in_report: hideSeatsInReport, updated_at: new Date().toISOString() })
      .eq('id', 1)
    setSettingsSaving(false)
    if (error) { setActionError(error.message); return }
    setBookingSettings({ group_min_seats, group_max_seats })
    setSettingsMessage(group_max_seats === null ? `Group bookings: ${group_min_seats}+ seats (full bus capacity).` : `Group bookings: ${group_min_seats}-${group_max_seats} seats.`)
    await refreshBookingSettings()
  }

  const handleToggleHideSeatsInReport = async (next: boolean) => {
    setHideSeatsSaving(true)
    setActionError(null)
    const { error } = await supabase
      .from('booking_settings')
      .update({ hide_seats_in_report: next, updated_at: new Date().toISOString() })
      .eq('id', 1)
    setHideSeatsSaving(false)
    if (error) { setActionError(error.message); return }
    setHideSeatsInReport(next)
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
    await Promise.all([onRefresh(), refreshAdminReservations(), refreshAdminBuses()])
  }

  const handleToggleBusLeader = async (reservation: Reservation) => {
    if (working) return
    const nextLeader = reservation.is_bus_leader !== true
    const busName = busNames.get(reservation.bus_id) ?? 'Unknown Bus'
    const action = nextLeader ? 'Assign' : 'Remove'
    const confirmed = window.confirm(
      `${action} ${reservation.student_name} (${reservation.student_id}, Seat ${reservation.seat_code}) as a Bus Leader for ${busName}?`,
    )
    if (!confirmed) return

    setWorking(true)
    setActionError(null)
    const { error } = await supabase
      .from('reservations')
      .update({ is_bus_leader: nextLeader })
      .eq('id', reservation.id)
    setWorking(false)

    if (error) {
      setActionError(error.message)
      return
    }

    setAdminReservations((current) =>
      current.map((item) =>
        item.id === reservation.id ? { ...item, is_bus_leader: nextLeader } : item,
      ),
    )
    await Promise.all([onRefresh(), refreshAdminReservations()])
  }

  const openEditor = (reservation: Reservation) => {
    setPendingCancel(null)
    setEditing({
      reservation,
      studentName: reservation.student_name,
      studentId: reservation.student_id,
      busId: reservation.bus_id,
      seatCode: reservation.seat_code,
    })
    setEditError(null)
    setActionError(null)
  }

  const handleSaveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editing || working) return

    const { reservation, busId, seatCode } = editing
    const name = editing.studentName.trim()
    const studentId = editing.studentId.trim().toUpperCase()

    if (!name || !studentId || !busId || !seatCode) {
      setEditError('Please complete every field before saving.')
      return
    }

    const seatTaken = adminReservations.some(
      (item) =>
        item.id !== reservation.id &&
        item.bus_id === busId &&
        item.seat_code === seatCode,
    )
    if (seatTaken) {
      setEditError('That seat was just booked by someone else. Choose a different seat.')
      return
    }

    const idTaken = adminReservations.some(
      (item) => item.id !== reservation.id && item.student_id === studentId,
    )
    if (idTaken) {
      setEditError('That index number already has an active reservation.')
      return
    }

    setWorking(true)
    setEditError(null)

    const { error } = await supabase
      .from('reservations')
      .update({
        student_name: name,
        student_id: studentId,
        bus_id: busId,
        seat_code: seatCode,
      })
      .eq('id', reservation.id)

    setWorking(false)

    if (error) {
      if (error.code === '23505') {
        const conflictByIndex = adminReservations.some(
          (item) => item.id !== reservation.id && item.student_id === studentId,
        )
        setEditError(
          conflictByIndex
            ? 'That index number already has an active reservation.'
            : 'That seat was just booked by someone else. Choose a different seat.',
        )
        return
      }
      setEditError(error.message)
      return
    }

    setEditing(null)
    await Promise.all([onRefresh(), refreshAdminReservations(), refreshAdminBuses()])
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
    await Promise.all([onRefresh(), refreshAdminReservations(), refreshAdminBuses()])
  }

  const handleToggleBusVisibility = async (bus: Bus) => {
    const bookings = bookingsPerBus.get(bus.id) ?? 0
    if (bus.is_active && bookings > 0) {
      setActionError(
        `Cannot hide: this bus already has ${bookings} active reservation${bookings === 1 ? '' : 's'}.`,
      )
      return
    }

    setWorking(true)
    setActionError(null)
    const { error } = await supabase
      .from('buses')
      .update({ is_active: !bus.is_active })
      .eq('id', bus.id)
    setWorking(false)

    if (error) {
      setActionError(error.message)
      return
    }

    await Promise.all([onRefresh(), refreshAdminBuses()])
  }

  const openBusEditor = (bus: Bus) => {
    setActionError(null)
    setBusEditError(null)
    setBusEdit({
      id: bus.id,
      name: bus.name,
      registrationNumber: bus.registration_number ?? '',
      displayName: bus.display_name ?? '',
      accentColor:
        getBusColorOption(bus.accent_color)?.id ??
        normalizeHexColor(bus.accent_color) ??
        nextUnusedBusColor(adminBuses),
      isActive: bus.is_active,
    })
    setBusLayoutDraft(bus.layout_matrix.map((row) => row.map((cell) => ({ ...cell }))))
  }

  const handleSaveBus = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!busEdit || working) return

    setWorking(true)
    setBusEditError(null)
    setActionError(null)

    const normalizedAccent =
      normalizeHexColor(busEdit.accentColor) ?? busEdit.accentColor

    const { error } = await supabase
      .from('buses')
      .update({
        registration_number: busEdit.registrationNumber.trim(),
        display_name: busEdit.displayName.trim() || busEdit.name,
        accent_color: normalizedAccent,
        is_active: busEdit.isActive,
        layout_matrix: busLayoutDraft ?? undefined,
      })
      .eq('id', busEdit.id)

    setWorking(false)

    if (error) {
      setBusEditError(error.message)
      return
    }

    setBusEdit(null)
    setBusLayoutDraft(null)
    await Promise.all([onRefresh(), refreshAdminBuses()])
  }

  const updateExistingBusBlockStatus = (
    busId: string,
    rowIndex: number,
    blockStartCell: number,
    blockEndCell: number,
    status: SeatStatus,
  ) => {
    if (!busLayoutDraft || !busEdit || busEdit.id !== busId) return

    const row = busLayoutDraft[rowIndex] ?? []
    const block = getRowSeatBlocks(row, rowIndex).find(
      (item) => item.startCell === blockStartCell && item.endCell === blockEndCell,
    )
    if (!block) return

    if (status !== 'active') {
      const reserved = reservedSeatsInBlock(busId, block.seatCodes)
      if (reserved.length > 0) {
        setBusEditError(
          `Reserved: ${reserved.join(', ')} — cancel or move booking first.`,
        )
        return
      }
    }

    setBusEditError(null)
    setBusLayoutDraft((current) =>
      current
        ? assignSeatCodes(
            setBlockSeatStatus(current, rowIndex, blockStartCell, blockEndCell, status),
          )
        : current,
    )
  }

  const downloadReservationsCsv = (rows: Reservation[], hideSeatAllocation: boolean) => {
    const header = [
      'Bus',
      ...(hideSeatAllocation ? [] : ['Seat']),
      'Category',
      'Student Name',
      'Index Number',
      'Bus Leader',
      'Group Ref',
      'Booked At',
    ]
    const escape = (value: string) => `"${value.replaceAll('"', '""')}"`
    const lines = rows.map((reservation) =>
      [
        busNames.get(reservation.bus_id) ?? 'Unknown Bus',
        ...(hideSeatAllocation ? [] : [reservation.seat_code]),
        bookingTypeLabel(bookingTypeFor(reservation)),
        reservation.student_name,
        reservation.student_id,
        reservation.is_bus_leader ? 'Yes' : 'No',
        reservation.booking_group_id,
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
    link.download = `bus-bookings-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleExportCsv = () => {
    downloadReservationsCsv(filteredReservations, hideSeatsInReport)
  }

  const handlePrintReport = () => {
    const opened = openPrintableBusReport({
      buses: adminBuses.length > 0 ? adminBuses : buses,
      reservations: adminReservations,
      busFilter,
      hideSeatAllocation: hideSeatsInReport,
    })
    if (!opened) {
      setActionError(
        'Unable to open the attendance print preview. Please allow pop-ups for this site and try again.',
      )
    }
  }

  const handlePurgeAllReservations = async () => {
    if (working || purgeConfirmText.trim() !== 'DELETE ALL') return

    setWorking(true)
    setActionError(null)
    setPurgeSuccess(null)

    try {
      downloadReservationsCsv(adminReservations, hideSeatsInReport)

      const { error } = await supabase
        .from('reservations')
        .delete()
        .neq('id', '00000000-0000-0000-0000-000000000000')

      if (error) {
        setActionError(error.message)
        return
      }

      setPurgeOpen(false)
      setPurgeConfirmText('')
      setPurgeSuccess(
        'All student reservation records have been purged. The final CSV manifest was downloaded before deletion.',
      )
      await Promise.all([onRefresh(), refreshAdminReservations(), refreshAdminBuses()])
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'The final CSV report could not be downloaded. No reservations were deleted.',
      )
    } finally {
      setWorking(false)
    }
  }

  const handleModeChange = (mode: CoachMode) => {
    setCoachMode(mode)
    setRowKinds([])
    setRawRows([])
    setDefaultRearBlockStatus('active')
    setBuilderError(null)
    setCreatedMessage(null)
  }

  const createLayoutRows = (kinds: TemplateId[], rearStatus: SeatStatus) => {
    const rows = kinds.map((kind) => cellsFor(coachMode, kind))
    if (rearStatus === 'active') return assignSeatCodes(rows)

    const rearRowIndex = kinds
      .map((kind, index) => ({ kind, index }))
      .filter((item) => item.kind === 'back')
      .map((item) => item.index)
      .pop()

    if (rearRowIndex === undefined) return assignSeatCodes(rows)

    const rearBlock = getRowSeatBlocks(rows[rearRowIndex], rearRowIndex)[0]
    if (!rearBlock) return assignSeatCodes(rows)

    return assignSeatCodes(
      setBlockSeatStatus(
        rows,
        rearRowIndex,
        rearBlock.startCell,
        rearBlock.endCell,
        rearStatus,
      ),
    )
  }

  const applyPreset = (preset: 'full' | 'empty') => {
    setBuilderError(null)
    setCreatedMessage(null)
    if (preset === 'empty') {
      setRowKinds([])
      setRawRows([])
      setDefaultRearBlockStatus('active')
      return
    }
    const kinds: TemplateId[] = [
      'front',
      ...Array.from({ length: 9 }, () => 'row' as TemplateId),
      'rear',
      'back',
    ]
    setRowKinds(kinds)
    setRawRows(createLayoutRows(kinds, defaultRearBlockStatus))
    setBusName((current) => current || `Bus ${String(buses.length + 1).padStart(2, '0')}`)
  }

  const appendRow = (id: TemplateId) => {
    setRowKinds((current) => [...current, id])
    setRawRows((current) => {
      const next = [...current, cellsFor(coachMode, id)]
      if (id === 'back' && defaultRearBlockStatus !== 'active') {
        const rowIndex = next.length - 1
        const block = getRowSeatBlocks(next[rowIndex], rowIndex)[0]
        if (block) {
          return assignSeatCodes(
            setBlockSeatStatus(
              next,
              rowIndex,
              block.startCell,
              block.endCell,
              defaultRearBlockStatus,
            ),
          )
        }
      }
      return assignSeatCodes(next)
    })
    setCreatedMessage(null)
  }

  const removeRow = (index: number) => {
    setRowKinds((current) => current.filter((_, position) => position !== index))
    setRawRows((current) =>
      assignSeatCodes(current.filter((_, position) => position !== index)),
    )
    setCreatedMessage(null)
  }

  const reservedSeatsInBlock = useCallback(
    (busId: string, seatCodes: string[]) => {
      const reserved = seatCodes.filter((seatCode) =>
        adminReservations.some(
          (reservation) => reservation.bus_id === busId && reservation.seat_code === seatCode,
        ),
      )
      return reserved
    },
    [adminReservations],
  )

  const updateBlockStatus = (rowIndex: number, blockStartCell: number, blockEndCell: number, status: SeatStatus) => {
    setBuilderError(null)
    setCreatedMessage(null)
    setRawRows((current) =>
      assignSeatCodes(
        setBlockSeatStatus(current, rowIndex, blockStartCell, blockEndCell, status),
      ),
    )
  }

  const toggleDefaultRearBlockStatus = () => {
    const nextStatus: SeatStatus = defaultRearBlockStatus === 'active' ? 'backup' : 'active'

    setDefaultRearBlockStatus(nextStatus)
    setBuilderError(null)
    setCreatedMessage(null)

    const lastBackIndex = rowKinds
      .map((kind, index) => ({ kind, index }))
      .filter((item) => item.kind === 'back')
      .map((item) => item.index)
      .pop()

    if (lastBackIndex === undefined) return

    setRawRows((current) => {
      const block = getRowSeatBlocks(current[lastBackIndex] ?? [], lastBackIndex)[0]
      if (!block) return current
      return assignSeatCodes(
        setBlockSeatStatus(
          current,
          lastBackIndex,
          block.startCell,
          block.endCell,
          nextStatus,
        ),
      )
    })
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
    const normalizedAccent = normalizeHexColor(builderAccentColor) ?? builderAccentColor

    const { error } = await supabase.from('buses').insert({
      name,
      registration_number: registrationNumber.trim(),
      display_name: displayName.trim() || name,
      accent_color: normalizedAccent,
      layout_matrix: previewRows,
      is_active: builderIsActive,
    })
    setWorking(false)

    if (error) {
      setBuilderError(error.message)
      return
    }

    setCreatedMessage(
      `${name} saved with ${countSeats(previewRows)} seats as ${builderIsActive ? 'Visible' : 'Hidden (Standby)'}.`,
    )
    setBusName('')
    setRegistrationNumber('')
    setDisplayName('')
    setAccentColor(null)
    setBuilderIsActive(false)
    setRowKinds([])
    setRawRows([])
    await Promise.all([onRefresh(), refreshAdminBuses()])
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
          <div className="flex flex-wrap items-center gap-2">
            <span
              title="Total active seat bookings across all buses"
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-300"
            >
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-slate-400" />
              {adminReservationsLoading
                ? 'Loading bookings…'
                : `${adminReservations.length} total ${
                    adminReservations.length === 1 ? 'booking' : 'bookings'
                  }`}
            </span>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 transition hover:border-teal-500/50 hover:text-teal-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        <div className="flex gap-2 border-b border-slate-800 px-5 py-3 sm:px-6">
          {([
            ['reservations', 'Reservations Manager'],
            ['messages', 'Group Messages'],
            ['builder', 'Dynamic Bus Builder'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === id
                  ? 'bg-teal-500 text-slate-950'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-teal-300'
              }`}
            >
              {id === 'messages' && <MessageSquareText className="h-3.5 w-3.5" />}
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

          {purgeSuccess && tab === 'reservations' && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-teal-500/40 bg-teal-500/10 px-3 py-2 text-xs text-teal-200"
            >
              <Check className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">{purgeSuccess}</span>
              <button
                type="button"
                aria-label="Dismiss cleanup confirmation"
                onClick={() => setPurgeSuccess(null)}
                className="rounded p-0.5 text-teal-300/70 transition hover:bg-teal-500/10 hover:text-teal-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {tab === 'reservations' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="mb-1 block text-[11px] text-slate-400">Bus</span>
                  <select
                    value={busFilter}
                    onChange={(event) => {
                      setBusFilter(event.target.value)
                      setCurrentPage(1)
                    }}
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
                    onChange={(event) => {
                      setSearch(event.target.value)
                      setCurrentPage(1)
                    }}
                    placeholder="Name, index number, or seat code"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] text-slate-400">
                    Rows per page
                  </span>
                  <div className="flex items-center gap-2">
                    <select
                      value={String(pageSizeSelection)}
                      onChange={(event) => {
                        const next = event.target.value
                        setPageSizeSelection(
                          next === 'all' || next === 'custom'
                            ? next
                            : (Number(next) as PageSizeSelection),
                        )
                        setCurrentPage(1)
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
                    >
                      <option value="10">10</option>
                      <option value="25">25</option>
                      <option value="50">50</option>
                      <option value="100">100</option>
                      <option value="all">All</option>
                      <option value="custom">Custom…</option>
                    </select>
                    {pageSizeSelection === 'custom' && (
                      <input
                        type="number"
                        min={1}
                        value={customPageSize}
                        onChange={(event) => {
                          setCustomPageSize(
                            Math.max(1, Math.trunc(Number(event.target.value) || 1)),
                          )
                          setCurrentPage(1)
                        }}
                        aria-label="Custom rows per page"
                        className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
                      />
                    )}
                  </div>
                </label>
                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={hideSeatsInReport}
                    disabled={hideSeatsSaving}
                    onChange={(e) => void handleToggleHideSeatsInReport(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-teal-500 focus:ring-teal-500/40"
                  />
                  <span className="select-none">
                    Hide seat allocation in report
                    {hideSeatsSaving ? <span className="ml-1 text-slate-500">(saving...)</span> : null}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-2 rounded-lg border border-teal-500/40 bg-teal-500/10 px-3 py-2 text-xs text-teal-300 transition hover:bg-teal-500/20"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={handlePrintReport}
                  title="Open a printable one-page-per-bus attendance sheet"
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-600 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-teal-500/50 hover:bg-slate-800 hover:text-teal-200"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Report
                </button>
              </div>

              {adminReservationsLoading && (
                <p className="text-[11px] text-teal-300">
                  Loading full reservation details…
                </p>
              )}

              {leaderSummaryGroups.length > 0 && (
                <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Crown className="h-4 w-4 text-amber-300" />
                    <h3 className="text-sm font-semibold text-amber-100">
                      Assigned Bus Leaders
                    </h3>
                    <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200">
                      {leaderSummaryGroups.reduce(
                        (total, group) => total + group.leaders.length,
                        0,
                      )}
                    </span>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {leaderSummaryGroups.map(({ bus, leaders }) => (
                      <div
                        key={bus.id}
                        className="rounded-lg border border-slate-800 bg-slate-950/50 p-3"
                      >
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          {bus.name}
                        </p>
                        <ul className="mt-2 space-y-1.5">
                          {leaders.map((leader) => (
                            <li
                              key={leader.id}
                              className="flex items-center justify-between gap-2 rounded-md bg-amber-400/5 px-2 py-1"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-medium text-amber-100">
                                  {leader.student_name}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  {leader.student_id} · Seat {leader.seat_code}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={working}
                                title="Remove this bus leader"
                                aria-label={`Remove ${leader.student_name} as bus leader`}
                                onClick={() => void handleToggleBusLeader(leader)}
                                className="shrink-0 rounded-md border border-amber-500/30 px-2 py-0.5 text-sm leading-none text-amber-300 transition hover:bg-amber-500/15 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                ×
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[880px] text-left text-xs">
                  <thead className="bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Bus</th>
                      <th className="px-3 py-2.5">Seat</th>
                      <th className="px-3 py-2.5">Student Name</th>
                      <th className="px-3 py-2.5">Index Number</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5">Leader</th>
                      <th className="px-3 py-2.5">Booked At</th>
                      <th className="px-3 py-2.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {paginatedReservations.map((reservation) => {
                      const group =
                        reservationsByGroup.get(reservation.booking_group_id) ?? [
                          reservation,
                        ]
                      const bookingType = bookingTypeFor(reservation)
                      const bus = busById.get(reservation.bus_id)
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
                            <BookingTypeBadge bookingType={bookingType} compact />
                          </td>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              disabled={working}
                              onClick={() => void handleToggleBusLeader(reservation)}
                              title={
                                reservation.is_bus_leader
                                  ? 'Remove this student as bus leader'
                                  : 'Make this student the bus leader'
                              }
                              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                                reservation.is_bus_leader
                                  ? 'border-amber-400/60 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-amber-400/50 hover:text-amber-200'
                              }`}
                            >
                              <Crown className="h-3 w-3" />
                              {reservation.is_bus_leader ? 'Bus Leader' : 'Make Leader'}
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-400">
                            {formatDate(reservation.created_at)}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                title="Download individual receipt"
                                onClick={() =>
                                  downloadReceipt({
                                    busName: bus?.name ?? 'Unknown Bus',
                                    registrationNumber: bus?.registration_number,
                                    busAccentHex: bus?.accent_color,
                                    bookingType: bookingTypeLabel(bookingType),
                                    bookingGroupId: reservation.booking_group_id,
                                    seats: [
                                      {
                                        seatCode: reservation.seat_code,
                                        studentName: reservation.student_name,
                                        studentId: reservation.student_id,
                                        isBusLeader:
                                          reservation.is_bus_leader === true,
                                      },
                                    ],
                                    bookedAt: reservation.created_at,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-teal-500/40 px-2 py-1 text-[11px] text-teal-300 transition hover:bg-teal-500/10"
                              >
                                <Download className="h-3 w-3" />
                                Receipt
                              </button>
                              {bookingType === 'group' && (
                                <button
                                  type="button"
                                  title="Download combined group receipt"
                                  onClick={() =>
                                    generateGroupReceiptPng({
                                      busName: bus?.name ?? 'Unknown Bus',
                                      registrationNumber: bus?.registration_number,
                                      busAccentHex: bus?.accent_color,
                                      bookingType: 'Group',
                                      bookingGroupId: reservation.booking_group_id,
                                      groupLeaderName:
                                        group.find((item) => item.is_bus_leader)?.student_name ??
                                        group[0]?.student_name,
                                      seats: group.map((item) => ({
                                        seatCode: item.seat_code,
                                        studentName: item.student_name,
                                        studentId: item.student_id,
                                        isBusLeader: item.is_bus_leader === true,
                                      })),
                                      bookedAt: reservation.created_at,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-red-500/40 px-2 py-1 text-[11px] text-red-300 transition hover:bg-red-500/10"
                                >
                                  <Users className="h-3 w-3" />
                                  Group
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditor(reservation)}
                                className="inline-flex items-center gap-1 rounded-md border border-teal-500/40 px-2 py-1 text-[11px] text-teal-300 transition hover:bg-teal-500/10"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditing(null)
                                  setPendingCancel(reservation)
                                }}
                                className="rounded-md border border-rose-900/60 px-2 py-1 text-[11px] text-rose-300 transition hover:bg-rose-950/50"
                              >
                                Cancel
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {totalFiltered === 0 && (
                  <p className="px-4 py-8 text-center text-xs text-slate-500">
                    No reservations match the current filters.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-slate-500">
                  Showing {totalFiltered === 0 ? 0 : pageStart + 1}–{pageEnd} of{' '}
                  {totalFiltered} reservations
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeCurrentPage <= 1}
                    onClick={() => setCurrentPage(Math.max(1, safeCurrentPage - 1))}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-teal-500/50 hover:text-teal-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="min-w-28 text-center text-[11px] text-slate-400">
                    Page {safeCurrentPage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeCurrentPage >= totalPages}
                    onClick={() =>
                      setCurrentPage(Math.min(totalPages, safeCurrentPage + 1))
                    }
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-teal-500/50 hover:text-teal-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>

              <section className="rounded-xl border border-rose-900/60 bg-rose-950/20 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-rose-200">
                      Post-Trip Data Cleanup
                    </h3>
                    <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-rose-200/70">
                      Download the final manifest before removing all student reservation
                      records. This cannot be undone.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActionError(null)
                      setPurgeSuccess(null)
                      setPurgeConfirmText('')
                      setPurgeOpen(true)
                    }}
                    className="inline-flex items-center gap-2 rounded-lg border border-rose-800 bg-rose-900/40 px-3 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-900/70"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Final CSV &amp; Purge All Reservations
                  </button>
                </div>
              </section>
            </div>
          ) : tab === 'messages' ? (
            <div className="space-y-5">
              <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                <h3 className="text-sm font-semibold text-slate-100">Group Messages</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Starter announcements are generated from your live buses and reservations.
                  Edit any message, reset it to refresh live data, then copy it into your
                  WhatsApp or Telegram batch group.
                </p>
                <div className="mt-3 flex flex-wrap items-end gap-3 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-400">
                      Bus for {'{bus_leaders}'}
                    </span>
                    <select
                      value={messageBusFilter}
                      onChange={(event) => setMessageBusFilter(event.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-teal-500 focus:outline-none"
                    >
                      <option value="all">All Buses</option>
                      {adminBuses.map((bus) => (
                        <option key={bus.id} value={bus.id}>
                          {bus.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="min-w-52 flex-1 text-[11px] leading-relaxed text-slate-500">
                    Add the optional{' '}
                    <code className="rounded bg-slate-800 px-1 py-0.5 text-teal-300">
                      {'{bus_leaders}'}
                    </code>{' '}
                    token anywhere in a message. It is replaced with the assigned leader
                    names and seat numbers when you copy the message.
                  </p>
                </div>
              </div>

              {MESSAGE_TEMPLATES.map((template) => {
                const rawMessage =
                  savedMessages[template.id] ?? liveMessages[template.id]
                const hasLeadersToken = /\{bus_leaders\}/i.test(rawMessage)
                const copied = copiedMessageId === template.id
                return (
                  <section
                    key={template.id}
                    className="rounded-xl border border-slate-800 bg-slate-950/50 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-semibold text-slate-100">
                          {template.label}
                        </h4>
                        <p className="mt-1 text-xs text-slate-500">
                          {template.description}
                        </p>
                      </div>
                      {copied && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-teal-500/40 bg-teal-500/10 px-2.5 py-1 text-[11px] font-medium text-teal-300">
                          <Check className="h-3 w-3" />
                          Copied & Saved!
                        </span>
                      )}
                    </div>
                    <textarea
                      rows={8}
                      value={rawMessage}
                      onChange={(event) => updateMessage(template.id, event.target.value)}
                      className="mt-3 w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs leading-relaxed text-slate-200 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                    />
                    {hasLeadersToken && (
                      <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2">
                        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                          <Crown className="h-3 w-3" />
                          Live {'{bus_leaders}'} preview ·{' '}
                          {messageBusFilter === 'all'
                            ? 'All buses'
                            : busNames.get(messageBusFilter) ?? 'Selected bus'}
                        </p>
                        <pre className="mt-1 whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-300">
                          {busLeadersText}
                        </pre>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => resetMessage(template.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-300 transition hover:border-teal-500/50 hover:text-teal-300"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reset to Default
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyMessage(template.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-teal-400"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy Message
                      </button>
                    </div>
                  </section>
                )
              })}
            </div>
          ) : (
            <div className="space-y-6">
              <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                <h3 className="text-sm font-semibold text-slate-100">Group Booking Settings</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Control how many seats a public group booking can include. Groups can start at 2 seats (non-adjacent). Couple mode remains exactly 2 adjacent seats.
                </p>
                <div className="mt-4 space-y-3">
                  <label className="flex items-start gap-2 text-xs text-slate-300">
                    <input
                      type="radio"
                      name="group-max-mode"
                      checked={settingsMode === 'full'}
                      onChange={() => setSettingsMode('full')}
                      className="mt-0.5 accent-teal-500"
                    />
                    <span>
                      <span className="font-medium text-slate-100">Full Available Bus Capacity</span>
                      <span className="block text-slate-500">Group max follows remaining available seats on the selected bus.</span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-slate-300">
                    <input
                      type="radio"
                      name="group-max-mode"
                      checked={settingsMode === 'fixed'}
                      onChange={() => setSettingsMode('fixed')}
                      className="mt-0.5 accent-teal-500"
                    />
                    <span className="flex-1">
                      <span className="font-medium text-slate-100">Fixed Maximum Seats</span>
                      <span className="block text-slate-500">Set a hard cap (for example 4, 6, or 8).</span>
                    </span>
                  </label>
                </div>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-400">Min seats per group</span>
                    <input
                      type="number"
                      min={2}
                      max={10}
                      value={bookingSettings.group_min_seats}
                      onChange={(e) => setBookingSettings((prev) => ({ ...prev, group_min_seats: Math.max(2, Math.min(10, Math.trunc(Number(e.target.value || 2)))) }))}
                      className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-teal-500 focus:outline-none"
                    />
                  </label>
                  {settingsMode === 'fixed' && (
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-slate-400">Custom max (&gt;= min)</span>
                      <input
                        type="number"
                        min={Math.max(2, bookingSettings.group_min_seats)}
                        value={settingsFixedMax}
                        onChange={(e) => setSettingsFixedMax(Math.max(Math.max(2, bookingSettings.group_min_seats), Math.trunc(Number(e.target.value || bookingSettings.group_min_seats))))}
                        className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-teal-500 focus:outline-none"
                      />
                    </label>
                  )}
                  <button
                    type="button"
                    disabled={settingsSaving}
                    onClick={() => void handleSaveSettings()}
                    className="inline-flex items-center gap-2 rounded-lg bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-teal-400 disabled:opacity-60"
                  >
                    {settingsSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    Save Group Settings
                  </button>
                  {settingsMessage && <span className="text-xs text-teal-300">{settingsMessage}</span>}
                </div>
                <p className="mt-2 text-[11px] text-slate-500">
                  Current: {bookingSettings.group_min_seats}+ seats{bookingSettings.group_max_seats === null ? ' (full bus capacity max)' : `, max ${bookingSettings.group_max_seats}`}. 2-person groups are allowed (non-adjacent). Couple mode remains adjacent-only.
                </p>
              </section>

              <section>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Existing Buses
                </h3>
                <div className="space-y-2">
                  {adminBuses.map((bus, index) => {
                    const bookings = bookingsPerBus.get(bus.id) ?? 0
                    const isEditing = busEdit?.id === bus.id
                    const hideLocked = bus.is_active && bookings > 0
                    const hideTitle = hideLocked
                      ? `Cannot hide: this bus already has ${bookings} active reservation${bookings === 1 ? '' : 's'}.`
                      : bus.is_active
                        ? 'Hide bus from students'
                        : 'Publish bus to students'
                    return (
                      <div
                        key={bus.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/50 p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              aria-hidden="true"
                              style={{ backgroundColor: getBusColor(bus, index) }}
                              className="h-8 w-1.5 shrink-0 rounded-full"
                            />
                            <div className="min-w-0">
                              <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-100">
                                <span className="truncate">{bus.name}</span>
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                    bus.is_active
                                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                      : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                                  }`}
                                >
                                  {bus.is_active ? (
                                    <Eye className="h-3 w-3" />
                                  ) : (
                                    <EyeOff className="h-3 w-3" />
                                  )}
                                  {bus.is_active ? 'Live / Visible' : 'Hidden / Standby'}
                                </span>
                              </p>
                              <p className="truncate text-[11px] text-slate-500">
                                {bus.display_name?.trim() || 'Display name not set'} ·{' '}
                                {bus.registration_number?.trim() || 'Registration pending'}{' '}
                                · {accentLabel(bus.accent_color)}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {countSeats(bus.layout_matrix)} seats · {bookings} active{' '}
                                {bookings === 1 ? 'booking' : 'bookings'}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={working || (hideLocked && bus.is_active)}
                              title={hideTitle}
                              onClick={() => void handleToggleBusVisibility(bus)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition disabled:cursor-not-allowed disabled:opacity-40 ${
                                bus.is_active
                                  ? 'border-amber-500/40 text-amber-300 hover:bg-amber-500/10'
                                  : 'border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10'
                              }`}
                            >
                              {bus.is_active ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              {bus.is_active ? 'Hide Bus' : 'Publish Bus'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setBusEditError(null)
                                if (isEditing) {
                                  setBusEdit(null)
                                  setBusLayoutDraft(null)
                                }
                                else openBusEditor(bus)
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/40 px-2.5 py-1.5 text-[11px] text-teal-300 transition hover:bg-teal-500/10"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              {isEditing ? 'Close Edit' : 'Edit Bus'}
                            </button>
                            <button
                              type="button"
                              disabled={bookings > 0 || working || adminReservationsLoading}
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
                        </div>
                        {hideLocked && (
                          <p className="mt-2 text-[11px] text-amber-300/90">
                            Cannot hide: this bus already has {bookings} active reservation{bookings === 1 ? '' : 's'}.
                          </p>
                        )}

                        {isEditing && busEdit && (
                          <form
                            onSubmit={handleSaveBus}
                            className="mt-3 space-y-3 border-t border-slate-800 pt-3"
                          >
                            {busEditError && (
                              <div
                                role="alert"
                                className="flex items-start gap-2 rounded-lg border border-rose-900/60 bg-rose-950/50 px-3 py-2 text-[11px] text-rose-200"
                              >
                                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>{busEditError}</span>
                              </div>
                            )}
                            <div className="grid gap-3 sm:grid-cols-2">
                              <label className="block">
                                <span className="mb-1 block text-[11px] text-slate-400">
                                  Registration Number
                                </span>
                                <input
                                  type="text"
                                  value={busEdit.registrationNumber}
                                  onChange={(event) =>
                                    setBusEdit({
                                      ...busEdit,
                                      registrationNumber: event.target.value,
                                    })
                                  }
                                  placeholder="e.g. NG-9999"
                                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-teal-500 focus:outline-none"
                                />
                              </label>
                              <label className="block">
                                <span className="mb-1 block text-[11px] text-slate-400">
                                  Bus Name
                                </span>
                                <input
                                  type="text"
                                  value={busEdit.displayName}
                                  onChange={(event) =>
                                    setBusEdit({
                                      ...busEdit,
                                      displayName: event.target.value,
                                    })
                                  }
                                  placeholder={bus.name}
                                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-teal-500 focus:outline-none"
                                />
                              </label>
                            </div>
                            <div>
                              <span className="mb-2 block text-[11px] text-slate-400">
                                Bus Color
                              </span>
                              <BusColorPicker
                                value={busEdit.accentColor}
                                onChange={(value) =>
                                  setBusEdit({ ...busEdit, accentColor: value })
                                }
                              />
                            </div>

                            <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                              <span className="mb-2 block text-[11px] text-slate-400">
                                Visibility
                              </span>
                              {(() => {
                                const editBookings = bookingsPerBus.get(bus.id) ?? 0
                                const hideLocked = bus.is_active && editBookings > 0
                                return (
                                  <>
                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        disabled={hideLocked}
                                        title={
                                          hideLocked
                                            ? `Cannot hide: this bus already has ${editBookings} active reservation${editBookings === 1 ? '' : 's'}.`
                                            : 'Hide bus from students'
                                        }
                                        onClick={() => setBusEdit({ ...busEdit, isActive: false })}
                                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition disabled:cursor-not-allowed disabled:opacity-40 ${
                                          !busEdit.isActive
                                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                                            : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                                        }`}
                                      >
                                        <EyeOff className="h-3.5 w-3.5" />
                                        Hidden (Standby)
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setBusEdit({ ...busEdit, isActive: true })}
                                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition ${
                                          busEdit.isActive
                                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                            : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                                        }`}
                                      >
                                        <Eye className="h-3.5 w-3.5" />
                                        Visible (Live)
                                      </button>
                                    </div>
                                    {hideLocked && (
                                      <p className="mt-2 text-[10px] text-amber-300/90">
                                        Cannot hide: this bus already has {editBookings} active reservation{editBookings === 1 ? '' : 's'}.
                                      </p>
                                    )}
                                  </>
                                )
                              })()}
                            </div>

                            <div className="rounded-xl border border-slate-800 bg-slate-950/50">
                              <div className="border-b border-slate-800 px-3 py-2">
                                <p className="text-[11px] text-slate-400">
                                  Seat blocks · disable 2-seat or 3-seat benches independently
                                </p>
                              </div>
                              <div className="max-h-60 space-y-2 overflow-y-auto p-2">
                                {(busLayoutDraft ?? bus.layout_matrix).map((row, rowIndex) => {
                                  const blocks = getRowSeatBlocks(row, rowIndex)
                                  if (blocks.length === 0) return null
                                  return (
                                    <div
                                      key={`${bus.id}-block-${rowIndex}`}
                                      className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2"
                                    >
                                      <p className="text-[10px] uppercase tracking-wider text-slate-500">
                                        Row {rowIndex + 1}
                                      </p>
                                      <div className="mt-2 flex flex-wrap gap-2">
                                        {blocks.map((block) => {
                                          const reserved = reservedSeatsInBlock(bus.id, block.seatCodes)
                                          const hasReserved = reserved.length > 0
                                          return (
                                            <div
                                              key={`${bus.id}-${rowIndex}-${block.startCell}`}
                                              className="flex min-w-0 items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950/70 px-2 py-1"
                                            >
                                              <span className="text-[10px] text-slate-500">
                                                {block.side === 'left'
                                                  ? 'Left'
                                                  : block.side === 'right'
                                                    ? 'Right'
                                                    : 'Bench'}
                                              </span>
                                              <span className="text-[10px] font-medium text-slate-300">
                                                {block.seatCodes.join(', ')}
                                              </span>
                                              <div className="ml-1 inline-flex overflow-hidden rounded border border-slate-700">
                                                {(['active', 'backup'] as const).map((option) => {
                                                  const disableBlocked =
                                                    option !== 'active' && hasReserved
                                                  return (
                                                    <button
                                                      key={option}
                                                      type="button"
                                                      title={
                                                        disableBlocked
                                                          ? `Reserved: ${reserved.join(', ')} — cancel or move booking first`
                                                          : undefined
                                                      }
                                                      onClick={() =>
                                                        updateExistingBusBlockStatus(
                                                          bus.id,
                                                          rowIndex,
                                                          block.startCell,
                                                          block.endCell,
                                                          option,
                                                        )
                                                      }
                                                      className={`px-1.5 py-0.5 text-[10px] font-medium transition ${
                                                        block.status === option
                                                          ? option === 'active'
                                                            ? 'bg-slate-700 text-slate-100'
                                                            : 'bg-amber-500/20 text-amber-300'
                                                          : 'text-slate-500 hover:bg-slate-800 hover:text-slate-300'
                                                      } ${
                                                        disableBlocked
                                                          ? 'cursor-not-allowed opacity-50'
                                                          : ''
                                                      }`}
                                                    >
                                                      {option === 'active' ? 'Active' : 'Backup'}
                                                    </button>
                                                  )
                                                })}
                                              </div>
                                              {hasReserved && (
                                                <span className="text-[10px] text-rose-300">
                                                  Reserved: {reserved.join(', ')}
                                                </span>
                                              )}
                                            </div>
                                          )
                                        })}
                                      </div>
                                    </div>
                                  )
                                })}
                              </div>
                            </div>

                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setBusEdit(null)
                                  setBusLayoutDraft(null)
                                  setBusEditError(null)
                                }}
                                className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-300 transition hover:bg-slate-800"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={working}
                                className="rounded-lg bg-teal-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 transition hover:bg-teal-400 disabled:opacity-60"
                              >
                                {working ? 'Saving…' : 'Save Bus'}
                              </button>
                            </div>
                          </form>
                        )}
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
                      ['luxury', 'Standard 2+2 Coach · 5 columns'],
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

                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="block">
                        <span className="mb-1 block text-xs text-slate-400">
                          Registration Number
                        </span>
                        <input
                          type="text"
                          value={registrationNumber}
                          onChange={(event) => setRegistrationNumber(event.target.value)}
                          placeholder="e.g. NG-9999"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs text-slate-400">
                          Display Name
                        </span>
                        <input
                          type="text"
                          value={displayName}
                          onChange={(event) => setDisplayName(event.target.value)}
                          placeholder="e.g. Hanthana Super Express"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-teal-500 focus:outline-none"
                        />
                      </label>
                      <div className="sm:col-span-3">
                        <span className="mb-2 block text-xs text-slate-400">
                          Bus Color
                        </span>
                        <BusColorPicker
                          value={builderAccentColor}
                          onChange={(value) => setAccentColor(value)}
                        />
                        <p className="mt-2 text-[10px] text-slate-500">
                          Defaults to the next unused color until you choose one.
                        </p>
                      </div>

                      <div className="sm:col-span-3 rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                        <span className="mb-2 block text-xs text-slate-400">
                          Visibility
                        </span>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setBuilderIsActive(false)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] transition ${
                              !builderIsActive
                                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                                : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                            }`}
                          >
                            <EyeOff className="h-3.5 w-3.5" />
                            Hidden (Standby — prepare now, publish on demand)
                          </button>
                          <button
                            type="button"
                            onClick={() => setBuilderIsActive(true)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] transition ${
                              builderIsActive
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                            }`}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Visible (Publish immediately)
                          </button>
                        </div>
                        <p className="mt-2 text-[10px] text-slate-500">
                          Hidden buses stay in Admin until you publish them; students only see visible buses.
                        </p>
                      </div>
                    </div>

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
                            : 'Standard 43-Seat (2+2 + Rear Door)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => applyPreset('empty')}
                          className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-300 transition hover:border-teal-500/50 hover:text-teal-300"
                        >
                          Custom Empty Bus
                        </button>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
                        <span className="text-[11px] text-slate-400">
                          Rear bench default:
                        </span>
                        <button
                          type="button"
                          onClick={toggleDefaultRearBlockStatus}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                            defaultRearBlockStatus === 'active'
                              ? 'border-slate-700 text-slate-300 hover:border-teal-500/50 hover:text-teal-300'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {defaultRearBlockStatus === 'active' ? 'Active' : 'Backup / Luggage'}
                        </button>
                        <span className="text-[10px] text-slate-500">
                          Applies to the rear bench block in presets and appended back rows.
                        </span>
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
                      <div className="max-h-72 space-y-2 overflow-y-auto p-2">
                        {rawRows.map((row, rowIndex) => {
                          const kind = rowKinds[rowIndex]
                          const blocks = getRowSeatBlocks(row, rowIndex)
                          return (
                            <div
                              key={`${kind ?? 'row'}-${rowIndex}`}
                              className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] text-slate-300">
                                  {rowIndex + 1}. {kind ? labelFor(coachMode, kind) : 'Row'}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Remove row ${rowIndex + 1}`}
                                  onClick={() => removeRow(rowIndex)}
                                  className="text-slate-500 transition hover:text-rose-300"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>

                              {blocks.length > 0 ? (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {blocks.map((block) => {
                                    const status = block.status
                                    return (
                                      <div
                                        key={`${rowIndex}-${block.startCell}-${block.endCell}`}
                                        className="flex min-w-0 items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950/70 px-2 py-1"
                                      >
                                        <span className="text-[10px] text-slate-500">
                                          {block.side === 'left'
                                            ? 'Left'
                                            : block.side === 'right'
                                              ? 'Right'
                                              : 'Bench'}
                                        </span>
                                        <span className="text-[10px] font-medium text-slate-300">
                                          {block.seatCodes.join(', ')}
                                        </span>
                                        <div className="ml-1 inline-flex overflow-hidden rounded border border-slate-700">
                                          {(['active', 'backup'] as const).map((option) => (
                                            <button
                                              key={option}
                                              type="button"
                                              onClick={() =>
                                                updateBlockStatus(
                                                  rowIndex,
                                                  block.startCell,
                                                  block.endCell,
                                                  option,
                                                )
                                              }
                                              className={`px-1.5 py-0.5 text-[10px] font-medium transition ${
                                                status === option
                                                  ? option === 'active'
                                                    ? 'bg-slate-700 text-slate-100'
                                                    : 'bg-amber-500/20 text-amber-300'
                                                  : 'text-slate-500 hover:bg-slate-800 hover:text-slate-300'
                                              }`}
                                            >
                                              {option === 'active' ? 'Active' : 'Backup'}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    )
                                  })}
                                </div>
                              ) : (
                                <p className="mt-2 text-[10px] text-slate-500">
                                  No seat blocks in this row.
                                </p>
                              )}
                            </div>
                          )
                        })}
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
                This seat is part of a {bookingTypeFor(pendingCancel) === 'group' ? 'group' : 'couple'} booking. Choose whether to cancel only this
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
                  Cancel Entire Group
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

      {editing && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/85 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl shadow-black/60"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Edit reservation
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Seat {editing.reservation.seat_code} ·{' '}
                  {busNames.get(editing.reservation.bus_id) ?? 'Unknown Bus'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close editor"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">
                  Student Full Name
                </span>
                <input
                  type="text"
                  required
                  value={editing.studentName}
                  onChange={(event) => {
                    setEditing({ ...editing, studentName: event.target.value })
                    setEditError(null)
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">
                  Index Number
                </span>
                <input
                  type="text"
                  required
                  value={editing.studentId}
                  onChange={(event) => {
                    setEditing({
                      ...editing,
                      studentId: event.target.value.trim().toUpperCase(),
                    })
                    setEditError(null)
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-medium uppercase tracking-wide text-slate-100 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Bus</span>
                <select
                  value={editing.busId}
                  onChange={(event) => {
                    setEditing({ ...editing, busId: event.target.value })
                    setEditError(null)
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                >
                  {editBusOptions.map((bus) => (
                    <option key={bus.id} value={bus.id}>
                      {bus.name}
                      {!bus.is_active ? ' (inactive)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-400">Seat Code</span>
                <select
                  value={editing.seatCode}
                  onChange={(event) => {
                    setEditing({ ...editing, seatCode: event.target.value })
                    setEditError(null)
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500/40"
                >
                  {editSeatOptions.map((code) => (
                    <option key={code} value={code}>
                      {code}
                      {code === editing.reservation.seat_code ? ' (current)' : ''}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-[10px] text-slate-500">
                  Only unbooked seats on the selected bus, plus the current seat, are
                  shown.
                </span>
              </label>
            </div>

            {editError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-lg border border-rose-900/60 bg-rose-950/50 px-3 py-2 text-xs text-rose-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 transition hover:bg-slate-800"
              >
                Discard Changes
              </button>
              <button
                type="submit"
                disabled={working}
                className="rounded-lg bg-teal-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {working ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {purgeOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="purge-title"
            className="w-full max-w-md rounded-2xl border border-rose-900/70 bg-slate-900 p-5 shadow-2xl shadow-black/60"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="rounded-xl border border-rose-900/60 bg-rose-950/50 p-2">
                  <Trash2 className="h-4 w-4 text-rose-300" />
                </div>
                <div>
                  <h3 id="purge-title" className="text-sm font-semibold text-slate-100">
                    Purge all student reservation records?
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                    The final CSV report will be downloaded first, then every exising{' '}
                    <span className="font-mono text-rose-300">reservation record</span> will be
                    deleted.
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close cleanup dialog"
                disabled={working}
                onClick={() => setPurgeOpen(false)}
                className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <label className="mt-5 block">
              <span className="mb-1 block text-xs text-slate-400">
                Type <span className="font-semibold text-rose-300">DELETE ALL</span> to
                confirm
              </span>
              <input
                type="text"
                value={purgeConfirmText}
                onChange={(event) => {
                  setPurgeConfirmText(event.target.value)
                  setActionError(null)
                }}
                placeholder="DELETE ALL"
                autoComplete="off"
                disabled={working}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-semibold tracking-wide text-slate-100 placeholder:text-slate-600 focus:border-rose-500 focus:outline-none focus:ring-1 focus:ring-rose-500/40 disabled:opacity-60"
              />
            </label>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={working}
                onClick={() => {
                  setPurgeOpen(false)
                  setPurgeConfirmText('')
                }}
                className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={working || purgeConfirmText.trim() !== 'DELETE ALL'}
                onClick={() => void handlePurgeAllReservations()}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-rose-50 transition hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {working && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {working ? 'Purging…' : 'Download CSV & Purge'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
