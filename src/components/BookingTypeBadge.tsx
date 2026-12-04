import { HeartHandshake, User, Users } from 'lucide-react'
import type { BookingType } from '../types/bus'

type BookingTypeBadgeProps = {
  bookingType?: BookingType
  isCouple?: boolean
  compact?: boolean
}

export default function BookingTypeBadge({
  bookingType,
  isCouple = false,
  compact = false,
}: BookingTypeBadgeProps) {
  const resolved: BookingType = bookingType ?? (isCouple ? 'couple' : 'single')
  const Icon = resolved === 'group' ? Users : resolved === 'couple' ? HeartHandshake : User
  const label = resolved === 'group' ? 'Group' : resolved === 'couple' ? 'Couple' : 'Single'
  const tone =
    resolved === 'group'
      ? 'border-red-500/35 bg-red-500/10 text-red-200'
      : resolved === 'couple'
        ? 'border-teal-500/30 bg-teal-500/10 text-teal-300'
        : 'border-slate-700 bg-slate-800/70 text-slate-300'

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${tone}`}
    >
      <Icon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden="true" />
      {label}
    </span>
  )
}
