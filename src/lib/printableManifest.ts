import type { Bus, Reservation } from '../types/bus'
import { countSeatCells, forEachSeatCell, isSeatDisabled } from './seatLayout'

export type PrintableBusReportOptions = {
  buses: Bus[]
  reservations: Reservation[]
  /** 'all' (default) prints every active bus; otherwise pass the selected bus id. */
  busFilter?: string
  generatedAt?: Date
  /** When true (default), hide seat codes/numbers in the printable report. */
  hideSeatAllocation?: boolean
}

type CategoryKind = 'badge' | 'muted' | 'plain'

type AttendanceRow = {
  number: number
  seatCode: string
  category: string
  categoryKind: CategoryKind
  studentName: string
  studentId: string
  isBusLeader: boolean
  blank?: boolean
}

type ManifestBlock = {
  label: string
  rows: AttendanceRow[]
}

type ManifestSection = {
  key: string
  title: string
  note: string
  blocks: ManifestBlock[]
}

const ATTENDANCE_CELL = '<td class="att"></td>'

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })

const seatSorter = (a: Reservation, b: Reservation) =>
  a.seat_code.localeCompare(b.seat_code, undefined, {
    numeric: true,
    sensitivity: 'base',
  })

const firstSeatCode = (members: Reservation[]): string =>
  [...members].sort(seatSorter)[0]?.seat_code ?? ''

const sortBlocks = (blocks: Reservation[][]): Reservation[][] =>
  [...blocks].sort((a, b) =>
    firstSeatCode(a).localeCompare(firstSeatCode(b), undefined, {
      numeric: true,
      sensitivity: 'base',
    }),
  )

const plural = (count: number, singular: string, pluralWord = `${singular}s`) =>
  count === 1 ? singular : pluralWord

const formatPrintedAt = (date: Date): string => {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date)
  } catch {
    return date.toLocaleString()
  }
}

const renderRow = (row: AttendanceRow, startsBlock: boolean, hideSeatAllocation: boolean): string => {
  const classes = [
    startsBlock ? 'block-start' : '',
    row.blank ? 'write-row' : '',
  ]
    .filter(Boolean)
    .join(' ')
  const categoryCell =
    row.categoryKind === 'badge'
      ? `<span class="group-badge">${escapeHtml(row.category)}</span>`
      : row.categoryKind === 'muted'
        ? `<span class="muted">${escapeHtml(row.category)}</span>`
        : escapeHtml(row.category)
  const nameCell = row.blank
    ? '<span class="write-line"></span>'
    : `${escapeHtml(row.studentName)}${
        row.isBusLeader ? ' <span class="leader-tag">BUS LEADER</span>' : ''
      }`
  const indexCell = row.blank
    ? '<span class="write-line"></span>'
    : escapeHtml(row.studentId)

  return `<tr${classes ? ` class="${classes}"` : ''}>
    <td class="num">${row.number}</td>
    ${hideSeatAllocation ? '' : `<td class="seat">${escapeHtml(row.seatCode)}</td>`}
    <td class="cat">${categoryCell}</td>
    <td class="name">${nameCell}</td>
    <td class="index">${indexCell}</td>
    ${ATTENDANCE_CELL}
  </tr>`
}

const renderSection = (section: ManifestSection, hideSeatAllocation: boolean): string => {
  const body = section.blocks
    .map((block) =>
      block.rows
        .map((row, index) => renderRow(row, Boolean(block.label) && index === 0, hideSeatAllocation))
        .join(''),
    )
    .join('')

  const colSpan = hideSeatAllocation ? 5 : 6
  return `<tbody class="manifest-section section-${section.key}">
    <tr class="section-row">
      <td colspan="${colSpan}">${escapeHtml(section.title)}
        <span class="section-note">• ${escapeHtml(section.note)}</span>
      </td>
    </tr>
    ${body}
  </tbody>`
}

const renderLeaders = (leaders: Reservation[], hideSeatAllocation: boolean): string => {
  if (leaders.length === 0) {
    return '<span class="muted">No bus leader assigned for this bus.</span>'
  }
  return leaders
    .map((leader) => {
      const tail = hideSeatAllocation
        ? ` • ${escapeHtml(leader.student_id)}`
        : ` • ${escapeHtml(leader.student_id)} • Seat ${escapeHtml(leader.seat_code)}`
      return `<span class="leader-chip"><strong>${escapeHtml(leader.student_name)}</strong>${tail}</span>`
    })
    .join('')
}

const buildManifest = (bus: Bus, reservations: Reservation[]) => {
  const busReservations = reservations.filter(
    (reservation) => reservation.bus_id === bus.id,
  )

  // Prefer stored booking_type (supports 2-person non-adjacent groups); fall back to group size.
  const groupsByBooking = new Map<string, Reservation[]>()
  for (const reservation of busReservations) {
    const members = groupsByBooking.get(reservation.booking_group_id) ?? []
    members.push(reservation)
    groupsByBooking.set(reservation.booking_group_id, members)
  }

  const groupBlocks: Reservation[][] = []
  const coupleBlocks: Reservation[][] = []
  const singleReservations: Reservation[] = []

  for (const members of groupsByBooking.values()) {
    const type = members[0]?.booking_type
    if (type === 'group') groupBlocks.push(members)
    else if (type === 'couple') coupleBlocks.push(members)
    else if (type === 'single') singleReservations.push(...members)
    else if (members.length >= 3) groupBlocks.push(members)
    else if (members.length === 2) coupleBlocks.push(members)
    else if (members.length === 1) singleReservations.push(members[0])
  }

  const sortedGroups = sortBlocks(groupBlocks)
  const sortedCouples = sortBlocks(coupleBlocks)
  singleReservations.sort(seatSorter)

  let rowNumber = 0
  const nextRowNumber = () => {
    rowNumber += 1
    return rowNumber
  }

  const sections: ManifestSection[] = []

  if (sortedGroups.length > 0) {
    const passengerCount = sortedGroups.reduce(
      (total, members) => total + members.length,
      0,
    )
    sections.push({
      key: 'groups',
      title: 'Groups',
      note: `${sortedGroups.length} ${plural(sortedGroups.length, 'group')} · ${passengerCount} ${plural(passengerCount, 'passenger')}`,
      blocks: sortedGroups.map((members, index) => {
        const label = `Group ${index + 1} · ${members.length} seats`
        return {
          label,
          rows: [...members].sort(seatSorter).map((reservation, memberIndex) => ({
            number: nextRowNumber(),
            seatCode: reservation.seat_code,
            category: memberIndex === 0 ? label : '↳ Member',
            categoryKind: memberIndex === 0 ? 'badge' : 'muted',
            studentName: reservation.student_name,
            studentId: reservation.student_id,
            isBusLeader: reservation.is_bus_leader === true,
          })),
        }
      }),
    })
  }

  if (sortedCouples.length > 0) {
    const passengerCount = sortedCouples.reduce(
      (total, members) => total + members.length,
      0,
    )
    sections.push({
      key: 'couples',
      title: 'Couples',
      note: `${sortedCouples.length} ${plural(sortedCouples.length, 'couple')} · ${passengerCount} ${plural(passengerCount, 'passenger')}`,
      blocks: sortedCouples.map((members, index) => {
        const label = `Couple ${index + 1}`
        return {
          label,
          rows: [...members].sort(seatSorter).map((reservation, memberIndex) => ({
            number: nextRowNumber(),
            seatCode: reservation.seat_code,
            category: memberIndex === 0 ? label : '↳ Member',
            categoryKind: memberIndex === 0 ? 'badge' : 'muted',
            studentName: reservation.student_name,
            studentId: reservation.student_id,
            isBusLeader: reservation.is_bus_leader === true,
          })),
        }
      }),
    })
  }

  if (singleReservations.length > 0) {
    sections.push({
      key: 'singles',
      title: 'Individuals',
      note: `${singleReservations.length} ${plural(singleReservations.length, 'single seat')}`,
      blocks: [
        {
          label: '',
          rows: singleReservations.map((reservation) => ({
            number: nextRowNumber(),
            seatCode: reservation.seat_code,
            category: 'Individual',
            categoryKind: 'plain',
            studentName: reservation.student_name,
            studentId: reservation.student_id,
            isBusLeader: reservation.is_bus_leader === true,
          })),
        },
      ],
    })
  }

  const backupSeatCodes: string[] = []
  forEachSeatCell(bus.layout_matrix, (cell) => {
    if (isSeatDisabled(cell)) backupSeatCodes.push(cell.seatCode)
  })

  if (backupSeatCodes.length > 0) {
    sections.push({
      key: 'backup',
      title: 'Backup / Standby Seats',
      note: `${backupSeatCodes.length} ${plural(backupSeatCodes.length, 'seat')}`,
      blocks: [
        {
          label: '',
          rows: backupSeatCodes.map((seatCode) => ({
            number: nextRowNumber(),
            seatCode,
            category: 'Backup',
            categoryKind: 'muted',
            studentName: '',
            studentId: '',
            isBusLeader: false,
            blank: true,
          })),
        },
      ],
    })
  }

  return {
    sections,
    leaders: busReservations
      .filter((reservation) => reservation.is_bus_leader === true)
      .sort(seatSorter),
    backupSeatCount: backupSeatCodes.length,
    reservedCount: busReservations.length,
    totalSeatCount: countSeatCells(bus.layout_matrix),
  }
}

const buildBusPage = (
  bus: Bus,
  reservations: Reservation[],
  printedAt: string,
  pageNumber: number,
  pageCount: number,
  hideSeatAllocation: boolean,
): string => {
  const { sections, leaders, backupSeatCount, reservedCount, totalSeatCount } =
    buildManifest(bus, reservations)
  const displayName = bus.display_name?.trim()
  const busName = displayName && displayName !== bus.name ? `${bus.name} · ${displayName}` : bus.name
  const registrationNumber = (bus.registration_number ?? '').trim()
  const hasRegistration = registrationNumber.length > 0 && !/pending/i.test(registrationNumber)
  const tableBody =
    sections.map((section) => renderSection(section, hideSeatAllocation)).join('') ||
    `<tbody><tr class="empty-row"><td colspan="${hideSeatAllocation ? 5 : 6}">No reservations or backup rows for this bus.</td></tr></tbody>`

  return `<section class="bus-page" aria-label="${escapeHtml(busName)} attendance sheet">
    <header class="page-header">
      <div class="header-row">
        <h1>${escapeHtml(busName)}${
          hasRegistration
            ? `<span class="reg">· Reg: ${escapeHtml(registrationNumber)}</span>`
            : ''
        }</h1>
        <div class="capacity" aria-label="Capacity breakdown">
          <span>Reserved: <strong>${reservedCount}</strong></span>
          <span class="cap-dot">·</span>
          <span>Backup Seats: <strong>${backupSeatCount}</strong></span>
          <span class="cap-dot">·</span>
          <span>Total Seats: <strong>${totalSeatCount}</strong></span>
        </div>
      </div>
      <div class="header-foot">
        <div class="leaders-box">
          <span class="leaders-label">Bus Leaders</span>
          ${renderLeaders(leaders, hideSeatAllocation)}
        </div>
        <p class="meta">Page ${pageNumber} of ${pageCount} · Printed ${escapeHtml(printedAt)}</p>
      </div>
    </header>
    <table>
      <colgroup>
        ${hideSeatAllocation
          ? `<col style="width:4%">
        <col style="width:15%">
        <col style="width:35%">
        <col style="width:10%">
        <col style="width:36%">`
          : `<col style="width:4%">
        <col style="width:6%">
        <col style="width:13%">
        <col style="width:31%">
        <col style="width:10%">
        <col style="width:36%">`}
      </colgroup>
      <thead>
        <tr>
          <th scope="col">#</th>
          ${hideSeatAllocation ? '' : '<th scope="col">Seat</th>'}
          <th scope="col">Category</th>
          <th scope="col">Student Name</th>
          <th scope="col">Index</th>
          <th scope="col" class="att">Attendance</th>
        </tr>
      </thead>
      ${tableBody}
    </table>
  </section>`
}

const PRINT_STYLES = `
  @page { size: A4 portrait; margin: 7mm 8mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: "Segoe UI", Arial, Helvetica, sans-serif;
    color: #111;
    background: #fff;
    font-size: 8.5pt;
    line-height: 1.1;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .bus-page {
    page-break-after: always;
    break-after: page;
  }
  .bus-page:last-child {
    page-break-after: auto;
    break-after: auto;
  }
  .page-header {
    border: 1.5px solid #111;
    padding: 3px 8px 4px;
    margin-bottom: 3px;
  }
  .header-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
  }
  h1 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 13px;
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .reg {
    margin-left: 5px;
    font-size: 7.5pt;
    font-weight: 500;
    color: #333;
  }
  .capacity {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: nowrap;
    justify-content: flex-end;
    gap: 4px;
    font-size: 7.5pt;
    white-space: nowrap;
  }
  .capacity strong { font-size: 9pt; }
  .cap-dot { color: #777; }
  .header-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 2px;
    padding-top: 2px;
    border-top: 1px solid #bbb;
  }
  .leaders-box {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px;
    min-width: 0;
  }
  .leaders-label {
    font-size: 6.5pt;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    margin-right: 2px;
  }
  .leader-chip {
    border: 1px solid #555;
    background: #f2f2f2;
    padding: 0 3px;
    font-size: 7pt;
    white-space: nowrap;
  }
  .leader-chip strong { font-weight: 700; }
  .meta {
    margin: 0;
    font-size: 6.5pt;
    color: #333;
    white-space: nowrap;
  }
  .muted { color: #555; }
  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  th, td {
    border: 1px solid #777;
    padding: 1.5px 5px;
    vertical-align: middle;
  }
  thead th {
    background: #e8e8e8;
    font-size: 6.8pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    height: 14px;
  }
  td {
    height: 15px;
    font-size: 8.5pt;
    line-height: 1;
  }
  .num, .seat { text-align: center; font-weight: 700; }
  .index {
    font-family: "Consolas", "Courier New", monospace;
    font-size: 8pt;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  th.att {
    text-align: left;
    padding-left: 6px;
  }
  td.att { padding: 0 5px; }
  .group-badge {
    display: inline-block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border: 1px solid #444;
    background: #f1f1f1;
    padding: 0 3px;
    font-size: 6.8pt;
    font-weight: 700;
  }
  .leader-tag {
    display: inline-block;
    margin-left: 3px;
    border: 1px solid #111;
    padding: 0 2px;
    font-size: 6pt;
    font-weight: 800;
    letter-spacing: 0.04em;
    background: #fff;
  }
  .section-row td {
    background: #ededed;
    border-top: 2px solid #111;
    border-bottom: 1.5px solid #111;
    font-size: 6.8pt;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    height: 13px;
    padding: 1px 5px;
  }
  .section-note {
    font-weight: 400;
    text-transform: none;
    letter-spacing: 0;
    color: #444;
  }
  tr.block-start td { border-top: 2.5px solid #111; }
  .write-line {
    display: block;
    width: 100%;
    height: 8px;
    border-bottom: 1px dotted #666;
  }
  .empty-row td, .empty-state {
    padding: 10px;
    text-align: center;
    color: #444;
    font-size: 9pt;
  }
  @media screen {
    body { background: #e5e7eb; padding: 16px; }
    .bus-page {
      width: 210mm;
      min-height: 297mm;
      margin: 0 auto 18px;
      padding: 7mm 8mm;
      background: #fff;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.22);
    }
  }
  @media print {
    html, body { background: #fff; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    .bus-page {
      page-break-after: always;
      break-after: page;
    }
    .bus-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
  }
`

export const openPrintableBusReport = ({
  buses,
  reservations,
  busFilter = 'all',
  generatedAt = new Date(),
  hideSeatAllocation = true,
}: PrintableBusReportOptions): boolean => {
  const targetBuses =
    busFilter && busFilter !== 'all'
      ? buses.filter((bus) => bus.id === busFilter)
      : buses.filter((bus) => bus.is_active)

  const printedAt = formatPrintedAt(generatedAt)
  const pageCount = Math.max(targetBuses.length, 1)
  const pages =
    targetBuses
      .map((bus, index) =>
        buildBusPage(bus, reservations, printedAt, index + 1, pageCount, hideSeatAllocation),
      )
      .join('\n') ||
    '<section class="bus-page empty-page"><p class="empty-state">No active buses are available for this report.</p></section>'

  const selectedBus = (() => {
    if (!(busFilter && busFilter !== 'all')) return null
    const b = targetBuses[0]
    if (!b) return null
    const dn = b.display_name?.trim()
    return dn && dn !== b.name ? `${b.name} · ${dn}` : b.name
  })()
  const documentTitle = selectedBus
    ? `Attendance Report — ${selectedBus}`
    : 'Attendance Report — All Buses'

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(documentTitle)}</title>
  <style>${PRINT_STYLES}</style>
</head>
<body>
${pages}
</body>
</html>`

  const printWindow = window.open('', '_blank', 'width=1280,height=960')
  if (!printWindow) return false

  printWindow.document.open()
  printWindow.document.write(html)
  printWindow.document.close()

  const runPrint = () => {
    try {
      printWindow.focus()
      printWindow.print()
    } catch {
      // The window may have been closed before the print dialog opened.
    }
  }

  if (printWindow.document.readyState === 'complete') {
    window.setTimeout(runPrint, 200)
  } else {
    printWindow.addEventListener(
      'load',
      () => window.setTimeout(runPrint, 200),
      { once: true },
    )
  }

  return true
}
