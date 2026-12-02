import type { CSSProperties } from 'react'
import type { Bus } from '../types/bus'

export type BusColor = {
  id: string
  label: string
  value: string
  barClass: string
  dotClass: string
  selectedCard: string
  selectedText: string
}

export type BusColorTheme = {
  id: string
  label: string
  value: string
  barClass: string
  dotClass: string
  selectedCardClass: string
  selectedTextClass: string
  dotStyle?: CSSProperties
  topBarStyle?: CSSProperties
  selectedCardStyle?: CSSProperties
  selectedTitleStyle?: CSSProperties
  receiptAccentHex: string
  isCustom: boolean
}

export const BUS_COLORS: readonly BusColor[] = [
  {
    id: 'sky',
    label: 'Sky Blue',
    value: '#38bdf8',
    barClass: 'bg-sky-400',
    dotClass: 'bg-sky-400',
    selectedCard: 'border-sky-400 bg-sky-500/10 ring-1 ring-sky-400/50',
    selectedText: 'text-sky-300',
  },
  {
    id: 'amber',
    label: 'Amber Gold',
    value: '#fbbf24',
    barClass: 'bg-amber-400',
    dotClass: 'bg-amber-400',
    selectedCard: 'border-amber-400 bg-amber-500/10 ring-1 ring-amber-400/50',
    selectedText: 'text-amber-300',
  },
  {
    id: 'violet',
    label: 'Violet',
    value: '#a78bfa',
    barClass: 'bg-violet-400',
    dotClass: 'bg-violet-400',
    selectedCard: 'border-violet-400 bg-violet-500/10 ring-1 ring-violet-400/50',
    selectedText: 'text-violet-300',
  },
  {
    id: 'orange',
    label: 'Orange',
    value: '#fb923c',
    barClass: 'bg-orange-400',
    dotClass: 'bg-orange-400',
    selectedCard: 'border-orange-400 bg-orange-500/10 ring-1 ring-orange-400/50',
    selectedText: 'text-orange-300',
  },
  {
    id: 'fuchsia',
    label: 'Fuchsia',
    value: '#e879f9',
    barClass: 'bg-fuchsia-400',
    dotClass: 'bg-fuchsia-400',
    selectedCard: 'border-fuchsia-400 bg-fuchsia-500/10 ring-1 ring-fuchsia-400/50',
    selectedText: 'text-fuchsia-300',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    value: '#818cf8',
    barClass: 'bg-indigo-400',
    dotClass: 'bg-indigo-400',
    selectedCard: 'border-indigo-400 bg-indigo-500/10 ring-1 ring-indigo-400/50',
    selectedText: 'text-indigo-300',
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

const HEX_COLOR_RE = /^#([0-9a-f]{6})$/i
const MIN_VISIBLE_LIGHTNESS = 0.42

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

const normalizeColorValue = (value?: string | null) =>
  value?.trim().toLowerCase() ?? ''

export const normalizeHexColor = (value?: string | null): string | null => {
  const trimmed = value?.trim()
  if (!trimmed) return null
  const prefixed = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
  const match = prefixed.match(HEX_COLOR_RE)
  return match ? `#${match[1].toUpperCase()}` : null
}

const hexToRgb = (hex: string) => {
  const normalized = normalizeHexColor(hex)
  if (!normalized) return null
  const value = normalized.slice(1)
  return {
    r: Number.parseInt(value.slice(0, 2), 16),
    g: Number.parseInt(value.slice(2, 4), 16),
    b: Number.parseInt(value.slice(4, 6), 16),
  }
}

const rgbToHex = ({ r, g, b }: { r: number; g: number; b: number }) =>
  `#${[r, g, b]
    .map((channel) => clamp(Math.round(channel), 0, 255).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`

const rgbToHsl = ({ r, g, b }: { r: number; g: number; b: number }) => {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const delta = max - min
  let h = 0
  if (delta !== 0) {
    if (max === rn) h = ((gn - bn) / delta) % 6
    else if (max === gn) h = (bn - rn) / delta + 2
    else h = (rn - gn) / delta + 4
  }
  h = Math.round(h * 60)
  if (h < 0) h += 360
  const l = (max + min) / 2
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1))
  return { h, s, l }
}

const hslToRgb = ({ h, s, l }: { h: number; s: number; l: number }) => {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let rn = 0
  let gn = 0
  let bn = 0
  if (h < 60) [rn, gn, bn] = [c, x, 0]
  else if (h < 120) [rn, gn, bn] = [x, c, 0]
  else if (h < 180) [rn, gn, bn] = [0, c, x]
  else if (h < 240) [rn, gn, bn] = [0, x, c]
  else if (h < 300) [rn, gn, bn] = [x, 0, c]
  else [rn, gn, bn] = [c, 0, x]
  return {
    r: (rn + m) * 255,
    g: (gn + m) * 255,
    b: (bn + m) * 255,
  }
}

const withVisibleLightness = (hex: string) => {
  const rgb = hexToRgb(hex)
  if (!rgb) return hex
  const hsl = rgbToHsl(rgb)
  if (hsl.l >= MIN_VISIBLE_LIGHTNESS) return normalizeHexColor(hex) ?? hex
  return rgbToHex(hslToRgb({ ...hsl, l: MIN_VISIBLE_LIGHTNESS }))
}

const toSelectedTitleColor = (hex: string) => {
  const rgb = hexToRgb(hex)
  if (!rgb) return '#E2E8F0'
  const hsl = rgbToHsl(rgb)
  const lightness = clamp(Math.max(hsl.l, 0.78), 0.76, 0.8)
  const saturation = hsl.s < 0.02 ? 0 : clamp(hsl.s, 0.35, 0.9)
  return rgbToHex(hslToRgb({ h: hsl.h, s: saturation, l: lightness }))
}

const presetToTheme = (color: BusColor): BusColorTheme => ({
  id: color.id,
  label: color.label,
  value: color.value,
  barClass: color.barClass,
  dotClass: color.dotClass,
  selectedCardClass: color.selectedCard,
  selectedTextClass: color.selectedText,
  receiptAccentHex: color.value.toUpperCase(),
  isCustom: false,
})

export const buildCustomBusTheme = (hex: string): BusColorTheme | null => {
  const normalized = normalizeHexColor(hex)
  const rgb = normalized ? hexToRgb(normalized) : null
  if (!normalized || !rgb) return null

  const visible = withVisibleLightness(normalized)
  const visibleRgb = hexToRgb(visible) ?? rgb
  const title = toSelectedTitleColor(normalized)

  return {
    id: normalized.toLowerCase(),
    label: 'Custom Color',
    value: normalized,
    barClass: '',
    dotClass: '',
    selectedCardClass: '',
    selectedTextClass: '',
    dotStyle: { backgroundColor: visible },
    topBarStyle: { backgroundColor: visible },
    selectedCardStyle: {
      borderColor: visible,
      boxShadow: `0 0 0 1px rgba(${visibleRgb.r}, ${visibleRgb.g}, ${visibleRgb.b}, 0.45)`,
      backgroundColor: `rgba(${visibleRgb.r}, ${visibleRgb.g}, ${visibleRgb.b}, 0.12)`,
    },
    selectedTitleStyle: { color: title },
    receiptAccentHex: normalized,
    isCustom: true,
  }
}

export const getBusColorOption = (value?: string | null): BusColor | null => {
  const normalized = normalizeColorValue(value)
  const id = LEGACY_COLOR_VALUES[normalized] ?? normalized
  return (
    BUS_COLORS.find((color) => color.id === id) ??
    BUS_COLORS.find((color) => color.value === normalized) ??
    null
  )
}

export const getBusColorTheme = (value?: string | null): BusColorTheme | null => {
  const preset = getBusColorOption(value)
  if (preset) return presetToTheme(preset)
  return buildCustomBusTheme(value ?? '')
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

export const getBusColorThemeForBus = (
  bus: Pick<Bus, 'accent_color'> | null | undefined,
  index: number,
): BusColorTheme => {
  const custom = buildCustomBusTheme(bus?.accent_color ?? '')
  if (custom) return custom
  return presetToTheme(getBusColorOptionForBus(bus, index))
}

export const getBusColor = (
  bus: Pick<Bus, 'accent_color'> | null | undefined,
  index: number,
): string => getBusColorThemeForBus(bus, index).receiptAccentHex

export const nextUnusedBusColor = (
  buses: readonly Pick<Bus, 'accent_color'>[],
): string => {
  const used = new Set(buses.map((bus) => getBusColorOption(bus.accent_color)?.id))
  return (
    BUS_COLORS.find((color) => !used.has(color.id))?.id ??
    BUS_COLORS[buses.length % BUS_COLORS.length].id
  )
}

export const formatBusColorLabel = (value?: string | null) => {
  const preset = getBusColorOption(value)
  if (preset) return preset.label
  const hex = normalizeHexColor(value)
  return hex ?? (value?.trim() ? value.trim().toUpperCase() : 'Default')
}
