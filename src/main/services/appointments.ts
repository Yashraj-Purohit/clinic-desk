import type { Database } from '../db/open'
import { AppError } from '@shared/errors'
import { istDate, istDayBoundsUtc } from '@shared/dates'
import type { AppointmentStatus, DaySchedule } from '@shared/appointments'
import type { Gender } from '@shared/patients'
import { currentAge } from './patients'

/** Every appointment on one IST calendar day, in time order, with counts per status. */
export function daySchedule(db: Database, date: unknown, now = new Date()): DaySchedule {
  const day = date === undefined || date === null || date === '' ? istDate(now) : date
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new AppError('INVALID', 'Choose a date')
  const { start, end } = istDayBoundsUtc(day)
  const rows = db
    .prepare(
      `SELECT a.id, a.ref_no, a.starts_at, a.duration_min, a.status, a.remarks,
              p.id AS patient_id, p.patient_code, p.full_name, p.gender, p.dob, p.age_at_registration, p.registered_at, p.mobile,
              coalesce((SELECT group_concat(i.name_snapshot, ', ') FROM appointment_items i WHERE i.appointment_id = a.id), '') AS services,
              coalesce((SELECT sum(i.total_paise) FROM appointment_items i WHERE i.appointment_id = a.id), 0) AS total
         FROM appointments a JOIN patients p ON p.id = a.patient_id
        WHERE a.starts_at >= ? AND a.starts_at < ?
        ORDER BY a.starts_at, a.id`
    )
    .all(start, end) as Array<{
    id: number
    ref_no: string
    starts_at: string
    duration_min: number
    status: AppointmentStatus
    remarks: string | null
    patient_id: number
    patient_code: string
    full_name: string
    gender: Gender
    dob: string | null
    age_at_registration: number | null
    registered_at: string
    mobile: string
    services: string
    total: number
  }>

  const counts: Record<AppointmentStatus, number> = { booked: 0, checked_in: 0, completed: 0, cancelled: 0, no_show: 0 }
  const today = istDate(now)
  const appointments = rows.map((r) => {
    counts[r.status]++
    return {
      id: r.id,
      refNo: r.ref_no,
      startsAt: r.starts_at,
      durationMin: r.duration_min,
      status: r.status,
      remarks: r.remarks,
      patient: {
        id: r.patient_id,
        patientCode: r.patient_code,
        fullName: r.full_name,
        gender: r.gender,
        age: currentAge(r, today),
        mobile: r.mobile
      },
      services: r.services,
      totalPaise: r.total
    }
  })
  return { date: day, appointments, counts }
}
