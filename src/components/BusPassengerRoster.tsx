import { Crown, Heart, User, Users } from 'lucide-react'
import type { PublicReservation } from '../types/bus'

type Props = {
  reservations: PublicReservation[]
  remaining: number
}

type GroupBucket = {
  id: string
  members: PublicReservation[]
}

const byName = (a: PublicReservation, b: PublicReservation) =>
  a.student_name.localeCompare(b.student_name, undefined, { sensitivity: 'base' })

const sortMembers = (members: PublicReservation[]) =>
  [...members].sort((a, b) => {
    if (a.is_bus_leader !== b.is_bus_leader) return a.is_bus_leader ? -1 : 1
    return byName(a, b)
  })

function MemberPill({ name, isLeader }: { name: string; isLeader: boolean }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-950/50 px-3 py-1.5 text-xs text-slate-200">
      <span className="truncate">{name}</span>
      {isLeader && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/50 bg-amber-400/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-200">
          <Crown className="h-2.5 w-2.5" aria-hidden="true" />
          Leader
        </span>
      )}
    </span>
  )
}

export default function BusPassengerRoster({ reservations, remaining }: Props) {
  const byGroup = new Map<string, PublicReservation[]>()
  for (const r of reservations) {
    const arr = byGroup.get(r.booking_group_id) ?? []
    arr.push(r)
    byGroup.set(r.booking_group_id, arr)
  }

  const groups: GroupBucket[] = []
  const couples: GroupBucket[] = []
  const individuals: PublicReservation[] = []

  for (const [id, members] of byGroup.entries()) {
    const type = members[0]?.booking_type
    const size = members.length
    if (type === 'group') groups.push({ id, members: sortMembers(members) })
    else if (type === 'couple') couples.push({ id, members: sortMembers(members) })
    else if (type === 'single') individuals.push(...sortMembers(members))
    else if (size >= 3) groups.push({ id, members: sortMembers(members) })
    else if (size === 2) couples.push({ id, members: sortMembers(members) })
    else if (members[0]) individuals.push(members[0])
  }

  groups.sort((a, b) => byName(a.members[0], b.members[0]))
  couples.sort((a, b) => byName(a.members[0], b.members[0]))
  individuals.sort(byName)

  const reserved = reservations.length

  return (
    <section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900/40 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Passenger roster</h3>
          <p className="mt-1 text-xs text-slate-500">Reserved passengers on this bus (names only).</p>
        </div>
        <p className="text-xs font-medium text-slate-300">
          <span className="text-white">{reserved}</span> reserved <span className="text-slate-600">·</span>{' '}
          <span className="text-white">{Math.max(0, remaining)}</span> spots remaining
        </p>
      </div>

      {reserved === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-700 bg-slate-950/40 p-4 text-center text-xs text-slate-500">
          No reservations yet for this bus.
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {groups.length > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <Users className="h-3.5 w-3.5 text-teal-400" />
                Groups <span className="text-slate-600">({groups.length})</span>
              </div>
              <div className="space-y-2">
                {groups.map((group) => (
                  <div key={group.id} className="rounded-xl border border-teal-500/15 bg-teal-500/[0.04] p-3">
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-wider text-teal-300/80">
                      Group · {group.members.length} passengers
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {group.members.map((m) => (
                        <MemberPill key={m.id} name={m.student_name} isLeader={m.is_bus_leader === true} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {couples.length > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <Heart className="h-3.5 w-3.5 text-teal-400" />
                Couples <span className="text-slate-600">({couples.length})</span>
              </div>
              <div className="space-y-2">
                {couples.map((couple) => (
                  <div key={couple.id} className="rounded-xl border border-sky-500/15 bg-sky-500/[0.04] p-3">
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-wider text-sky-300/80">
                      Couple · 2 passengers
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {couple.members.map((m) => (
                        <MemberPill key={m.id} name={m.student_name} isLeader={m.is_bus_leader === true} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {individuals.length > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <User className="h-3.5 w-3.5 text-teal-400" />
                Individuals <span className="text-slate-600">({individuals.length})</span>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/20 p-3">
                <div className="flex flex-wrap gap-2">
                  {individuals.map((m) => (
                    <MemberPill key={m.id} name={m.student_name} isLeader={m.is_bus_leader === true} />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
