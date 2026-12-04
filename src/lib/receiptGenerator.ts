import { getBusColorTheme, normalizeHexColor } from './busColors'

export type ReceiptBookingType = 'Single' | 'Couple' | 'Group'

export type ReceiptPassenger = {
  seatCode: string
  studentName: string
  studentId: string
  isBusLeader?: boolean
}

export type ReceiptData = {
  busName: string
  registrationNumber?: string
  busAccentHex?: string | null
  bookingType: ReceiptBookingType
  seats: ReceiptPassenger[]
  bookedAt?: string
  siteUrl?: string
  bookingGroupId?: string
  groupLeaderName?: string
}

export const EXPRESSWAY_SAFETY_NOTICE =
  'Safety Notice: Under Sri Lankan expressway regulations, all passengers must wear seat belts at all times when travelling on expressways.'

export const RECEIPT_DISCLAIMER =
  'Wear seat belts at all times when travelling on expressways (required by law). Check the platform before departure for final bus assignments.'

const WIDTH = 800
const HEIGHT = 520
const FONT_FAMILY = '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif'
const FALLBACK_ACCENT = '#14b8a6'

const normalizeAccent = (value?: string | null) =>
  getBusColorTheme(value)?.receiptAccentHex ??
  normalizeHexColor(value) ??
  FALLBACK_ACCENT

const withAlpha = (hex: string, alpha: number) => {
  const value = hex.slice(1)
  const red = Number.parseInt(value.slice(0, 2), 16)
  const green = Number.parseInt(value.slice(2, 4), 16)
  const blue = Number.parseInt(value.slice(4, 6), 16)
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

const roundedRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) => {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + r)
  ctx.lineTo(x + width, y + height - r)
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  ctx.lineTo(x + r, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

const fillRoundedRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  color: string,
) => {
  roundedRect(ctx, x, y, width, height, radius)
  ctx.fillStyle = color
  ctx.fill()
}

const strokeRoundedRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  color: string,
  lineWidth = 1,
) => {
  roundedRect(ctx, x, y, width, height, radius)
  ctx.strokeStyle = color
  ctx.lineWidth = lineWidth
  ctx.stroke()
}

const setFont = (
  ctx: CanvasRenderingContext2D,
  size: number,
  weight: number | string = 400,
) => {
  ctx.font = `${weight} ${size}px ${FONT_FAMILY}`
}

const truncateToWidth = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
) => {
  if (ctx.measureText(text).width <= maxWidth) return text
  let shortened = text
  while (shortened.length > 1 && ctx.measureText(`${shortened}…`).width > maxWidth) {
    shortened = shortened.slice(0, -1)
  }
  return `${shortened}…`
}

const drawText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  weight: number | string = 400,
  maxWidth?: number,
) => {
  setFont(ctx, size, weight)
  ctx.fillStyle = color
  ctx.fillText(maxWidth ? truncateToWidth(ctx, text, maxWidth) : text, x, y)
}

const wrapText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] => {
  const lines: string[] = []
  let line = ''

  for (const word of text.trim().split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate
      continue
    }
    if (line) lines.push(line)
    line = word
  }

  if (line) lines.push(line)
  return lines
}

const formatBookedAt = (value?: string) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

const groupRef = (id?: string) => (id ? id.replace(/-/g, '').slice(0, 8).toUpperCase() : '')

export const receiptFilename = (data: ReceiptData) => {
  if (data.bookingType === 'Group' && data.bookingGroupId) {
    return `batch-trip-group-${groupRef(data.bookingGroupId)}.png`
  }
  const code =
    data.seats
      .map((seat) => seat.seatCode)
      .join('-')
      .replace(/[^\da-zA-Z_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'pass'
  return `batch-trip-seat-${code}.png`
}

const createGroupReceiptCanvas = (data: ReceiptData): HTMLCanvasElement => {
  const margin = 48
  const contentWidth = WIDTH - margin * 2
  const rowHeight = 34
  const rows = data.seats
  const noticeHeight = 104
  const headerHeight = 250
  const tableHeaderHeight = 34
  const height = Math.max(620, headerHeight + tableHeaderHeight + rows.length * rowHeight + noticeHeight + 90)
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is not available for receipt generation.')

  const accent = normalizeAccent(data.busAccentHex)
  ctx.fillStyle = '#020617'
  ctx.fillRect(0, 0, WIDTH, height)
  roundedRect(ctx, 6, 6, WIDTH - 12, height - 12, 22)
  ctx.fillStyle = '#0f172a'
  ctx.fill()
  ctx.save()
  ctx.clip()
  ctx.fillStyle = accent
  ctx.fillRect(6, 6, WIDTH - 12, 10)
  ctx.restore()
  strokeRoundedRect(ctx, 7, 7, WIDTH - 14, height - 14, 21, '#1e293b', 2)

  setFont(ctx, 21, 700)
  const heading = 'HANTHANA BATCH TRIP — '
  const headingWidth = ctx.measureText(heading).width
  ctx.fillStyle = accent
  ctx.fillText(heading, margin, 66)
  ctx.fillStyle = '#e2e8f0'
  ctx.fillText('GROUP SEAT RECEIPT', margin + headingWidth, 66)
  drawText(ctx, 'Official group boarding pass · keep this receipt until arrival', margin, 88, 11, '#64748b')

  const bookedAt = formatBookedAt(data.bookedAt)
  if (bookedAt) {
    ctx.textAlign = 'right'
    drawText(ctx, `Booked ${bookedAt}`, WIDTH - margin, 66, 11, '#94a3b8', 500, 260)
    ctx.textAlign = 'left'
  }

  fillRoundedRect(ctx, margin, 106, contentWidth, 116, 14, '#111c30')
  strokeRoundedRect(ctx, margin, 106, contentWidth, 116, 14, '#243449')
  fillRoundedRect(ctx, margin, 122, 4, 60, 2, accent)
  drawText(ctx, 'BUS', margin + 20, 132, 10, '#94a3b8', 700)
  drawText(ctx, data.busName || 'Unknown bus', margin + 20, 158, 20, '#f1f5f9', 600, 470)
  const registration = data.registrationNumber?.trim()
  drawText(
    ctx,
    registration ? `Reg ${registration}` : 'Registration to be confirmed on platform',
    margin + 20,
    180,
    12,
    registration ? '#fbbf24' : '#94a3b8',
    500,
    470,
  )
  const ref = groupRef(data.bookingGroupId)
  drawText(ctx, `Group Ref: ${ref || 'N/A'}`, margin + 20, 202, 12, '#cbd5e1', 600)
  drawText(ctx, `Group Leader: ${data.groupLeaderName || data.seats[0]?.studentName || 'N/A'}`, margin + 250, 202, 12, '#cbd5e1', 500, 390)

  const pillWidth = 104
  const pillX = margin + contentWidth - pillWidth - 18
  fillRoundedRect(ctx, pillX, 130, pillWidth, 32, 16, withAlpha(accent, 0.16))
  strokeRoundedRect(ctx, pillX, 130, pillWidth, 32, 16, withAlpha(accent, 0.5))
  ctx.textAlign = 'center'
  drawText(ctx, 'Group', pillX + pillWidth / 2, 151, 13, accent, 700)
  ctx.textAlign = 'left'

  const tableY = 242
  drawText(ctx, 'GROUP MEMBERS', margin, 233, 11, '#94a3b8', 700)
  ctx.textAlign = 'right'
  drawText(ctx, `${rows.length} passengers`, margin + contentWidth, 233, 11, '#64748b', 500)
  ctx.textAlign = 'left'
  fillRoundedRect(ctx, margin, tableY, contentWidth, tableHeaderHeight, 10, '#172235')
  drawText(ctx, 'SEAT', margin + 16, tableY + 22, 10, '#94a3b8', 700)
  drawText(ctx, 'STUDENT NAME', margin + 110, tableY + 22, 10, '#94a3b8', 700)
  drawText(ctx, 'INDEX NUMBER', margin + 470, tableY + 22, 10, '#94a3b8', 700)

  rows.forEach((seat, index) => {
    const y = tableY + tableHeaderHeight + index * rowHeight
    fillRoundedRect(ctx, margin, y, contentWidth, rowHeight, 0, index % 2 === 0 ? '#111c30' : '#0f172a')
    drawText(ctx, seat.seatCode, margin + 16, y + 22, 12, accent, 700, 70)
    drawText(ctx, seat.studentName, margin + 110, y + 22, 12, '#e2e8f0', 500, 330)
    drawText(ctx, seat.studentId, margin + 470, y + 22, 12, '#f1f5f9', 600, 200)
  })
  strokeRoundedRect(ctx, margin, tableY, contentWidth, tableHeaderHeight + rows.length * rowHeight, 10, '#243449')

  const noticeY = tableY + tableHeaderHeight + rows.length * rowHeight + 24
  fillRoundedRect(ctx, margin, noticeY, contentWidth, noticeHeight, 12, '#2b2318')
  strokeRoundedRect(ctx, margin, noticeY, contentWidth, noticeHeight, 12, '#b45309')
  fillRoundedRect(ctx, margin, noticeY + 8, 4, 82, 2, accent)
  drawText(ctx, 'IMPORTANT NOTICE', margin + 22, noticeY + 23, 11, '#fbbf24', 700)
  setFont(ctx, 12, 500)
  const disclaimerLines = wrapText(ctx, RECEIPT_DISCLAIMER, contentWidth - 44)
  disclaimerLines.slice(0, 3).forEach((line, i) => {
    ctx.fillStyle = '#fde68a'
    ctx.fillText(line, margin + 22, noticeY + 42 + i * 16)
  })
  const platformUrl = data.siteUrl?.trim() || import.meta.env.VITE_PUBLIC_SITE_URL || window.location.origin
  setFont(ctx, 11, 600)
  ctx.fillStyle = accent
  ctx.fillText(truncateToWidth(ctx, `Verify at ${platformUrl}`, contentWidth - 44), margin + 22, noticeY + 92)
  return canvas
}

export const createReceiptCanvas = (data: ReceiptData): HTMLCanvasElement => {
  if (data.bookingType === 'Group' && data.seats.length > 2) return createGroupReceiptCanvas(data)
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is not available for receipt generation.')

  const accent = normalizeAccent(data.busAccentHex)
  const margin = 48
  const contentWidth = WIDTH - margin * 2

  ctx.fillStyle = '#020617'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  roundedRect(ctx, 6, 6, WIDTH - 12, HEIGHT - 12, 22)
  ctx.fillStyle = '#0f172a'
  ctx.fill()
  ctx.save()
  ctx.clip()
  ctx.fillStyle = accent
  ctx.fillRect(6, 6, WIDTH - 12, 10)
  ctx.restore()
  strokeRoundedRect(ctx, 7, 7, WIDTH - 14, HEIGHT - 14, 21, '#1e293b', 2)

  setFont(ctx, 21, 700)
  const heading = 'HANTHANA BATCH TRIP — '
  const headingWidth = ctx.measureText(heading).width
  ctx.fillStyle = accent
  ctx.fillText(heading, margin, 66)
  ctx.fillStyle = '#e2e8f0'
  ctx.fillText('SEAT RESERVATION RECEIPT', margin + headingWidth, 66)
  drawText(
    ctx,
    'Official boarding pass · keep this receipt until arrival',
    margin,
    88,
    11,
    '#64748b',
  )

  const bookedAt = formatBookedAt(data.bookedAt)
  if (bookedAt) {
    ctx.textAlign = 'right'
    drawText(ctx, `Booked ${bookedAt}`, WIDTH - margin, 66, 11, '#94a3b8', 500, 260)
    ctx.textAlign = 'left'
  }

  fillRoundedRect(ctx, margin, 106, contentWidth, 92, 14, '#111c30')
  strokeRoundedRect(ctx, margin, 106, contentWidth, 92, 14, '#243449')
  fillRoundedRect(ctx, margin, 122, 4, 60, 2, accent)

  drawText(ctx, 'BUS', margin + 20, 132, 10, '#94a3b8', 700)
  drawText(
    ctx,
    data.busName || 'Unknown bus',
    margin + 20,
    158,
    20,
    '#f1f5f9',
    600,
    470,
  )
  const registration = data.registrationNumber?.trim()
  drawText(
    ctx,
    registration ? `Reg ${registration}` : 'Registration to be confirmed on platform',
    margin + 20,
    180,
    12,
    registration ? '#fbbf24' : '#94a3b8',
    500,
    470,
  )

  const pillWidth = 104
  const pillX = margin + contentWidth - pillWidth - 18
  fillRoundedRect(ctx, pillX, 130, pillWidth, 32, 16, withAlpha(accent, 0.16))
  strokeRoundedRect(ctx, pillX, 130, pillWidth, 32, 16, withAlpha(accent, 0.5))
  ctx.textAlign = 'center'
  drawText(ctx, data.bookingType, pillX + pillWidth / 2, 151, 13, accent, 700)
  ctx.textAlign = 'left'

  if (data.seats.some((seat) => seat.isBusLeader === true)) {
    fillRoundedRect(ctx, pillX, 168, pillWidth, 24, 12, 'rgba(245, 158, 11, 0.16)')
    strokeRoundedRect(ctx, pillX, 168, pillWidth, 24, 12, 'rgba(245, 158, 11, 0.55)')
    ctx.textAlign = 'center'
    drawText(ctx, 'BUS LEADER', pillX + pillWidth / 2, 184, 10, '#fbbf24', 700)
    ctx.textAlign = 'left'
  }

  drawText(ctx, 'PASSENGERS', margin, 233, 11, '#94a3b8', 700)
  ctx.textAlign = 'right'
  drawText(
    ctx,
    `${data.seats.length} ${data.seats.length === 1 ? 'passenger' : 'passengers'}`,
    margin + contentWidth,
    233,
    11,
    '#64748b',
    500,
  )
  ctx.textAlign = 'left'

  const rowHeight = 60
  data.seats.slice(0, 2).forEach((seat, index) => {
    const y = 246 + index * (rowHeight + 8)
    fillRoundedRect(ctx, margin, y, contentWidth, rowHeight, 12, '#131f33')
    strokeRoundedRect(ctx, margin, y, contentWidth, rowHeight, 12, '#22314a')

    const badgeX = margin + 14
    const badgeY = y + 12
    fillRoundedRect(ctx, badgeX, badgeY, 88, 36, 8, withAlpha(accent, 0.16))
    strokeRoundedRect(ctx, badgeX, badgeY, 88, 36, 8, withAlpha(accent, 0.55))
    ctx.textAlign = 'center'
    drawText(ctx, seat.seatCode, badgeX + 44, badgeY + 24, 16, accent, 700, 78)
    ctx.textAlign = 'left'

    drawText(ctx, 'FULL NAME', margin + 118, y + 23, 10, '#64748b', 700)
    drawText(ctx, seat.studentName, margin + 118, y + 44, 14, '#e2e8f0', 500, 330)

    drawText(ctx, 'INDEX NUMBER', margin + 474, y + 23, 10, '#64748b', 700)
    drawText(ctx, seat.studentId, margin + 474, y + 44, 14, '#f1f5f9', 600, 215)
  })

  const noticeY = 392
  fillRoundedRect(ctx, margin, noticeY, contentWidth, 98, 12, '#2b2318')
  strokeRoundedRect(ctx, margin, noticeY, contentWidth, 98, 12, '#b45309')
  fillRoundedRect(ctx, margin, noticeY + 8, 4, 82, 2, accent)

  drawText(ctx, 'IMPORTANT NOTICE', margin + 22, noticeY + 23, 11, '#fbbf24', 700)
  setFont(ctx, 12, 500)
  const disclaimerLines = wrapText(ctx, RECEIPT_DISCLAIMER, contentWidth - 44)
  disclaimerLines.slice(0, 3).forEach((line, index) => {
    ctx.fillStyle = '#fde68a'
    ctx.fillText(line, margin + 22, noticeY + 42 + index * 16)
  })

  const platformUrl =
    data.siteUrl?.trim() ||
    import.meta.env.VITE_PUBLIC_SITE_URL ||
    window.location.origin
  setFont(ctx, 11, 600)
  ctx.fillStyle = accent
  ctx.fillText(
    truncateToWidth(ctx, `Verify at ${platformUrl}`, contentWidth - 44),
    margin + 22,
    noticeY + 88,
  )

  return canvas
}

export const generateGroupReceiptPng = (data: ReceiptData): string => {
  const payload = { ...data, bookingType: 'Group' as const }
  const filename = `batch-trip-group-${groupRef(payload.bookingGroupId) || 'receipt'}.png`
  const link = document.createElement('a')
  link.href = createGroupReceiptCanvas(payload).toDataURL('image/png')
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  return filename
}

export const downloadReceipt = (data: ReceiptData): string => {
  const filename = receiptFilename(data)
  const link = document.createElement('a')
  link.href = createReceiptCanvas(data).toDataURL('image/png')
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  return filename
}
