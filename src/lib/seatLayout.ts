import type { Bus, LayoutCell } from '../types/bus'

export type SeatDisableReason = 'backup'
export type SeatStatus = 'active' | SeatDisableReason

export interface SeatBlock {
  rowIndex: number
  blockIndex: number
  startCell: number
  endCell: number
  seatCodes: string[]
  status: SeatStatus
  side: 'left' | 'right' | 'single'
}

export const isSeatCell = (
  cell: LayoutCell | null | undefined,
): cell is LayoutCell & { type: 'seat'; seatCode: string } =>
  Boolean(cell && cell.type === 'seat' && cell.seatCode)

export const normalizeSeatStatus = (cell: LayoutCell | null | undefined): SeatStatus => {
  if (!cell || cell.type !== 'seat') return 'active'
  if (cell.disabled === true) return 'backup'
  return 'active'
}

export const isSeatDisabled = (cell: LayoutCell | null | undefined): boolean =>
  normalizeSeatStatus(cell) !== 'active'

export const seatDisableLabel = (_reason?: SeatDisableReason | null): string => 'Backup / Luggage'

export const getRowSeatBlocks = (row: LayoutCell[], rowIndex = 0): SeatBlock[] => {
  const blocks: Array<{
    startCell: number
    endCell: number
    seatCodes: string[]
    status: SeatStatus
  }> = []

  let current: {
    startCell: number
    endCell: number
    seatCodes: string[]
    status: SeatStatus
  } | null = null

  row.forEach((cell, cellIndex) => {
    if (isSeatCell(cell)) {
      if (!current) {
        current = {
          startCell: cellIndex,
          endCell: cellIndex,
          seatCodes: [cell.seatCode],
          status: normalizeSeatStatus(cell),
        }
        return
      }

      current.endCell = cellIndex
      current.seatCodes.push(cell.seatCode)
      return
    }

    if (current) {
      blocks.push(current)
      current = null
    }
  })

  if (current) blocks.push(current)

  return blocks.map((block, blockIndex) => ({
    rowIndex,
    blockIndex,
    ...block,
    side:
      blocks.length === 1
        ? 'single'
        : blockIndex === 0
          ? 'left'
          : blockIndex === blocks.length - 1
            ? 'right'
            : 'left',
  }))
}

export const forEachSeatCell = (
  layout: LayoutCell[][],
  visitor: (cell: LayoutCell & { seatCode: string }, rowIndex: number, cellIndex: number) => void,
) => {
  layout.forEach((row, rowIndex) => {
    row.forEach((cell, cellIndex) => {
      if (isSeatCell(cell)) visitor(cell, rowIndex, cellIndex)
    })
  })
}

export const countBookableSeats = (layout: LayoutCell[][]): number => {
  let count = 0
  forEachSeatCell(layout, (cell) => {
    if (!isSeatDisabled(cell)) count += 1
  })
  return count
}

export const countSeatCells = (layout: LayoutCell[][]): number => {
  let count = 0
  forEachSeatCell(layout, () => {
    count += 1
  })
  return count
}

export const getBookableSeatCodes = (bus: Pick<Bus, 'layout_matrix'>): string[] => {
  const codes: string[] = []
  forEachSeatCell(bus.layout_matrix, (cell) => {
    if (!isSeatDisabled(cell)) codes.push(cell.seatCode)
  })
  return codes
}

export const getBookableSeatCount = (bus: Pick<Bus, 'layout_matrix'>): number =>
  countBookableSeats(bus.layout_matrix)

export const findSeatCell = (
  layout: LayoutCell[][],
  seatCode: string,
): (LayoutCell & { seatCode: string }) | null => {
  for (const row of layout) {
    for (const cell of row) {
      if (isSeatCell(cell) && cell.seatCode === seatCode) return cell
    }
  }
  return null
}

export const isSeatCodeDisabled = (
  layout: LayoutCell[][],
  seatCode: string,
): boolean => {
  const cell = findSeatCell(layout, seatCode)
  return cell ? isSeatDisabled(cell) : false
}

export const getAvailableSeatCodes = (
  bus: Pick<Bus, 'layout_matrix'>,
  reservedSeatCodes: Set<string>,
): string[] => getBookableSeatCodes(bus).filter((code) => !reservedSeatCodes.has(code))

export const getAvailableAdjacentPairs = (
  bus: Pick<Bus, 'layout_matrix'>,
  reservedSeatCodes: Set<string>,
): string[][] => {
  const pairs: string[][] = []
  bus.layout_matrix.forEach((row, rowIndex) => {
    const blocks = getRowSeatBlocks(row, rowIndex)
    for (const block of blocks) {
      if (block.status !== 'active') continue
      const ordered = block.seatCodes.filter((code) => !reservedSeatCodes.has(code))
      for (let i = 0; i < ordered.length - 1; i++) {
        const a = ordered[i]
        const b = ordered[i + 1]
        const aIdx = block.seatCodes.indexOf(a)
        const bIdx = block.seatCodes.indexOf(b)
        if (bIdx - aIdx === 1) pairs.push([a, b])
      }
    }
  })
  return pairs
}

const shuffle = <T,>(items: T[]): T[] => {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export const pickRandomSeats = (
  bus: Pick<Bus, 'layout_matrix'>,
  reservedSeatCodes: Set<string>,
  count: number,
  bookingType?: 'single' | 'couple' | 'group',
): { seats: string[] } | { error: string } => {
  if (count === 2 && bookingType === 'couple') {
    const pairs = getAvailableAdjacentPairs(bus, reservedSeatCodes)
    if (pairs.length > 0) {
      const pair = pairs[Math.floor(Math.random() * pairs.length)]
      return { seats: [...pair] }
    }
    const available = getAvailableSeatCodes(bus, reservedSeatCodes)
    if (available.length >= 2) {
      return {
        error:
          'No adjacent seat pair is available on this bus right now (remaining seats are not side-by-side). You can book as a 2-person Group (non-adjacent) or as two Single seats, or switch to another bus.',
      }
    }
    return { error: `Not enough remaining seats on this bus (${available.length} remaining).` }
  }

  const available = getAvailableSeatCodes(bus, reservedSeatCodes)
  if (available.length < count) {
    return { error: `Not enough remaining seats on this bus (${available.length} remaining).` }
  }
  return { seats: shuffle(available).slice(0, count) }
}

export const setBlockSeatStatus = (
  layout: LayoutCell[][],
  rowIndex: number,
  blockStartCell: number,
  blockEndCell: number,
  status: SeatStatus,
): LayoutCell[][] =>
  layout.map((row, rIndex) => {
    if (rIndex !== rowIndex) return row
    return row.map((cell, cIndex) => {
      if (cIndex < blockStartCell || cIndex > blockEndCell || !isSeatCell(cell)) {
        return cell
      }
      const next = { ...cell }
      if (status === 'active') {
        delete next.disabled
        delete next.disabledReason
      } else {
        next.disabled = true
        next.disabledReason = status
      }
      return next
    })
  })

export const applySeatStatusToAllBlocks = (
  layout: LayoutCell[][],
  status: SeatStatus,
  predicate: (block: SeatBlock, row: LayoutCell[]) => boolean,
): LayoutCell[][] =>
  layout.map((row, rowIndex) => {
    const blocks = getRowSeatBlocks(row, rowIndex).filter((block) => predicate(block, row))
    if (blocks.length === 0) return row

    const targets = new Set<number>()
    for (const block of blocks) {
      for (let i = block.startCell; i <= block.endCell; i += 1) targets.add(i)
    }

    return row.map((cell, cellIndex) => {
      if (!targets.has(cellIndex) || !isSeatCell(cell)) return cell
      const next = { ...cell }
      if (status === 'active') {
        delete next.disabled
        delete next.disabledReason
      } else {
        next.disabled = true
        next.disabledReason = status
      }
      return next
    })
  })
