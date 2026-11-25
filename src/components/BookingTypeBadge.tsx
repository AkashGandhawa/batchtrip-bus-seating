import { User, Users } from 'lucide-react'

type BookingTypeBadgeProps = {
  isCouple: boolean
  compact?: boolean
}

export default function BookingTypeBadge({
  isCouple,
  compact = false,
}: BookingTypeBadgeProps) {
  const Icon = isCouple ? Users : User

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${
        isCouple
          ? 'border-teal-500/30 bg-teal-500/10 text-teal-300'
          : 'border-slate-700 bg-slate-800/70 text-slate-300'
      }`}
    >
      <Icon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden="true" />
      {isCouple ? 'Couple' : 'Single'}
    </span>
  )
}
