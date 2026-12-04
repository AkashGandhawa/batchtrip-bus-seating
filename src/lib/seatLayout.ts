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
