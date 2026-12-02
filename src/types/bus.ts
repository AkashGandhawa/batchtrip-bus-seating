export type CellType = 'seat' | 'aisle' | 'door' | 'driver'
export type SeatDisableReason = 'backup'

export interface LayoutCell {
  type: CellType
  colSpan: number
  seatCode?: string
  label?: string
  disabled?: boolean
  disabledReason?: SeatDisableReason
}

export interface Bus {
  id: string
  name: string
  registration_number?: string
  display_name?: string
  accent_color: string | null
  layout_matrix: LayoutCell[][]
  is_active: boolean
  created_at: string
}

export interface Reservation {
  id: string
  bus_id: string
  seat_code: string
  student_id: string
  student_name: string
  booking_group_id: string
  created_at: string
}

export type PublicReservation = Omit<Reservation, 'student_id'>

export interface SeatBookingInput {
  seat_code: string
  student_id: string
  student_name: string
}
