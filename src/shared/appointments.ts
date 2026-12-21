import type { Gender } from './patients'

export type AppointmentStatus = 'booked' | 'checked_in' | 'completed' | 'cancelled' | 'no_show'

/** One row on the Today board. */
export interface DayAppointment {
  id: number
  refNo: string
  startsAt: string
  durationMin: number
  status: AppointmentStatus
  remarks: string | null
  patient: {
    id: number
    patientCode: string
    fullName: string
    gender: Gender
    age: number | null
    mobile: string
  }
  services: string
  totalPaise: number
}

export interface DaySchedule {
  date: string
  appointments: DayAppointment[]
  counts: Record<AppointmentStatus, number>
}
