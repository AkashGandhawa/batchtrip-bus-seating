import type { Bus } from '../types/bus'

export type BusColor = {
  id: string
  label: string
  value: string
}

export const BUS_COLORS: readonly BusColor[] = [
  { id: 'sky', label: 'Sky Blue', value: '#38bdf8' },
  { id: 'amber', label: 'Amber Gold', value: '#fbbf24' },
  { id: 'violet', label: 'Violet', value: '#a78bfa' },
  { id: 'orange', label: 'Orange', value: '#fb923c' },
  { id: 'fuchsia', label: 'Fuchsia', value: '#e879f9' },
  { id: 'indigo', label: 'Indigo', value: '#818cf8' },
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
