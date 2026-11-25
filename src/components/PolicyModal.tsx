import { useEffect } from 'react'
import { FileText, ShieldCheck, X } from 'lucide-react'

export type PolicyKind = 'privacy' | 'terms'

type PolicyModalProps = {
  policy: PolicyKind | null
  onClose: () => void
  onSelect: (policy: PolicyKind) => void
}

const POLICIES = {
  privacy: {
    title: 'Privacy Notice',
    icon: ShieldCheck,
    intro:
      'We keep reservation data minimal and use it only to run this batch trip safely.',
    points: [
      'We collect each student’s Full Name and University Index Number when a seat is reserved.',
      'That information is used solely for batch trip bus seat allocation and attendance manifests.',
      'Student names appear on the seat map so friends can coordinate seating. Index numbers are masked from public endpoints and are accessible only to trip organizers and via exact-match personal lookup.',
      'All reservation records will be deleted after the trip concludes.',
    ],
  },
  terms: {
    title: 'Terms of Use',
    icon: FileText,
    intro:
      'Seats are a limited shared resource. Please reserve honestly and travel with your assigned bus.',
    points: [
      'Each student index number is limited to one seat reservation for the entire round-trip journey, with the same assigned bus throughout.',
      'Couple bookings require two valid student index numbers seated adjacently.',
      'False or impersonated bookings may be removed by organizers.',
      'Any modifications or cancellations after confirmation must be requested through the trip organizing committee.',
    ],
  },
} as const

export default function PolicyModal({
  policy,
  onClose,
  onSelect,
}: PolicyModalProps) {
  useEffect(() => {
    if (!policy) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [policy, onClose])

  if (!policy) return null

  const content = POLICIES[policy]
  const Icon = content.icon

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-slate-950/85 px-4 py-16 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="policy-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/60"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-2">
              <Icon className="h-5 w-5 text-teal-400" />
            </div>
            <div>
              <h2 id="policy-title" className="text-base font-semibold text-slate-100">
                {content.title}
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Hanthana Batch Trip · Bus Seat Reservation
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close policy"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex gap-2 border-b border-slate-800">
          {(Object.keys(POLICIES) as PolicyKind[]).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => onSelect(kind)}
              aria-pressed={policy === kind}
              className={`border-b-2 px-3 py-2 text-xs font-medium transition ${
                policy === kind
                  ? 'border-teal-400 text-teal-300'
                  : 'border-transparent text-slate-500 hover:text-slate-300'
              }`}
            >
              {POLICIES[kind].title}
            </button>
          ))}
        </div>

        <p className="mt-4 text-xs leading-relaxed text-slate-400">{content.intro}</p>

        <ul className="mt-4 space-y-3">
          {content.points.map((point) => (
            <li key={point} className="flex gap-3 text-xs leading-relaxed text-slate-300">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-400" />
              <span>{point}</span>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full rounded-lg bg-teal-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-teal-400"
        >
          Got it
        </button>
      </div>
    </div>
  )
}
