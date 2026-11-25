import type { Bus } from '../types/bus'

export type BusColor = {
  id: string
  label: string
  value: string
  barClass: string
  dotClass: string
  selectedBorderClass: string
  selectedBackgroundClass: string
  selectedTitleClass: string
}

export const BUS_COLORS: readonly BusColor[] = [
  {
    id: 'sky',
    label: 'Sky Blue',
    value: '#38bdf8',
    barClass: 'bg-sky-400',
    dotClass: 'bg-sky-400',
    selectedBorderClass: 'border-sky-400',
    selectedBackgroundClass: 'bg-sky-500/10',
    selectedTitleClass: 'text-sky-300',
  },
  {
    id: 'amber',
    label: 'Amber Gold',
    value: '#fbbf24',
    barClass: 'bg-amber-400',
    dotClass: 'bg-amber-400',
    selectedBorderClass: 'border-amber-400',
    selectedBackgroundClass: 'bg-amber-500/10',
    selectedTitleClass: 'text-amber-300',
  },
  {
    id: 'violet',
    label: 'Violet',
    value: '#a78bfa',
    barClass: 'bg-violet-400',
    dotClass: 'bg-violet-400',
    selectedBorderClass: 'border-violet-400',
    selectedBackgroundClass: 'bg-violet-500/10',
    selectedTitleClass: 'text-violet-300',
  },
  {
    id: 'orange',
    label: 'Orange',
    value: '#fb923c',
    barClass: 'bg-orange-400',
    dotClass: 'bg-orange-400',
    selectedBorderClass: 'border-orange-400',
    selectedBackgroundClass: 'bg-orange-500/10',
    selectedTitleClass: 'text-orange-300',
  },
  {
    id: 'fuchsia',
    label: 'Fuchsia',
    value: '#e879f9',
    barClass: 'bg-fuchsia-400',
    dotClass: 'bg-fuchsia-400',
    selectedBorderClass: 'border-fuchsia-400',
    selectedBackgroundClass: 'bg-fuchsia-500/10',
    selectedTitleClass: 'text-fuchsia-300',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    value: '#818cf8',
    barClass: 'bg-indigo-400',
    dotClass: 'bg-indigo-400',
    selectedBorderClass: 'border-indigo-400',
    selectedBackgroundClass: 'bg-indigo-500/10',
    selectedTitleClass: 'text-indigo-300',
  },
]

const LEGACY_COLOR_VALUES: Record<string, string> = {
  '#38bdf8': 'sky',
  '#fbbf24': 'amber',
  '#a78bfa': 'violet',
  '#14b8a6': 'sky',
  '#fb7185': 'fuchsia',
  sky: 'sky',
  amber: 'amber',
  violet: 'violet',
  orange: 'orange',
  fuchsia: 'fuchsia',
  indigo: 'indigo',
}

const normalizeColorValue = (value?: string | null) =>
  value?.trim().toLowerCase() ?? ''

export const getBusColorOption = (value?: string | null): BusColor | null => {
  const normalized = normalizeColorValue(value)
  const id = LEGACY_COLOR_VALUES[normalized] ?? normalized
  return BUS_COLORS.find((color) => color.id === id) ?? null
}

export const getBusColorIndex = (
  bus: Pick<Bus, 'accent_color'> | null | undefined,
  index: number,
) => {
  const selected = getBusColorOption(bus?.accent_color)
  if (selected) return BUS_COLORS.indexOf(selected)
  const safeIndex = Number.isFinite(index) ? Math.trunc(Math.abs(index)) : 0
  return safeIndex % BUS_COLORS.length
}

export const getBusColorOptionForBus = (
  bus: Pick<Bus, 'accent_color'> | null | undefined,
  index: number,
): BusColor => BUS_COLORS[getBusColorIndex(bus, index)]

export const getBusColor = (
  bus: Pick<Bus, 'accent_color'> | null | undefined,
  index: number,
): string => getBusColorOptionForBus(bus, index).value

export const nextUnusedBusColor = (
  buses: readonly Pick<Bus, 'accent_color'>[],
): string => {
  const used = new Set(buses.map((bus) => getBusColorOption(bus.accent_color)?.id))
  return (
    BUS_COLORS.find((color) => !used.has(color.id))?.id ??
    BUS_COLORS[buses.length % BUS_COLORS.length].id
  )
}
