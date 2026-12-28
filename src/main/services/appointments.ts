import type { Database } from '../db/open'
import { AppError } from '@shared/errors'
import type { SessionUser } from '@shared/auth'
import { addDays, istDate, istDayBoundsUtc, istToUtc } from '@shared/dates'
import { computeLine, BillingError, type Discount } from '@shared/gst'
import { formatRupees } from '@shared/money'
import { formatAppointmentRef } from '@shared/numbering'
import type {
  AppointmentDetail,
  AppointmentStatus,
  BillingRules,
  BookingOptions,
  ClinicHours,
  DayAppointment,
  DaySchedule,
  ServiceArea,
  ServiceOption,
  StatusAction,
  VisitLine
} from '@shared/appointments'
import { allowedActions } from '@shared/appointments'
export { allowedActions }
import type { Gender } from '@shared/patients'
import { currentAge } from './patients'
import { audit, getSetting } from './audit'
import { gstRate, hsnCode } from './catalog'
import { id as validId, int, obj, oneOf, optionalText, text } from './validate'

// Settings and options ------------------------------------------------------------------------

export function clinicHours(db: Database): ClinicHours {
  return {
    start: getSetting(db, 'day_start') ?? '10:00',
    end: getSetting(db, 'day_end') ?? '20:00',
    slotMin: Number(getSetting(db, 'slot_min') ?? 15)
  }
}

/**
 * Administrators: any discount up to the price, and "Other" services.
 * Reception: up to `reception_max_discount_bp` (default 10%), "Other" if `reception_other_allowed`.
 */
export function billingRules(db: Database, user: SessionUser): BillingRules {
  if (user.role === 'admin') return { maxDiscountBp: null, otherAllowed: true }
  return {
    maxDiscountBp: Number(getSetting(db, 'reception_max_discount_bp') ?? 1000),
    otherAllowed: (getSetting(db, 'reception_other_allowed') ?? 'true') === 'true'
  }
}

function activeServices(db: Database): ServiceOption[] {
  return (
    db
      .prepare(
        `SELECT s.id, s.category, s.name, s.base_price_paise, s.is_other, s.sac_code, s.areas, s.unit, t.rate_bp
           FROM services s JOIN tax_rates t ON t.id = s.default_tax_rate_id
          WHERE s.active = 1 ORDER BY s.category, s.sort_order, s.name`
      )
      .all() as Array<{ id: number; category: 'consultation' | 'procedure'; name: string; base_price_paise: number; is_other: number; sac_code: string | null; areas: string; unit: string | null; rate_bp: number }>
  ).map((s) => ({ id: s.id, category: s.category, name: s.name, pricePaise: s.base_price_paise, taxRateBp: s.rate_bp, isOther: s.is_other === 1, hsn: s.sac_code, unit: s.unit, areas: JSON.parse(s.areas) as ServiceArea[] }))
}

export function bookingOptions(db: Database, user: SessionUser): BookingOptions {
  return {
    services: activeServices(db),
    doctors: db.prepare('SELECT id, full_name AS fullName FROM doctors WHERE active = 1 ORDER BY id').all() as Array<{ id: number; fullName: string }>,
    hours: clinicHours(db),
    rules: billingRules(db, user)
  }
}

// Reading ----------------------------------------------------------------------------------------

interface ApptRow {
  id: number
  ref_no: string
  starts_at: string
  duration_min: number
  status: AppointmentStatus
  remarks: string | null
  checked_in_at: string | null
  completed_at: string | null
  cancelled_at: string | null
  cancel_reason: string | null
  doctor_id: number
  doctor_name: string
  patient_id: number
  patient_code: string
  full_name: string
  gender: Gender
  dob: string | null
  age_at_registration: number | null
  registered_at: string
  mobile: string
  services: string
  discount_ex_tax: number
  taxable: number
  tax: number
  total: number
  billed: 0 | 1
}

const APPT_SELECT = `
  SELECT a.id, a.ref_no, a.starts_at, a.duration_min, a.status, a.remarks, a.checked_in_at, a.completed_at, a.cancelled_at, a.cancel_reason,
         a.doctor_id, d.full_name AS doctor_name,
         p.id AS patient_id, p.patient_code, p.full_name, p.gender, p.dob, p.age_at_registration, p.registered_at, p.mobile,
         coalesce((SELECT group_concat(i.name_snapshot, ', ') FROM appointment_items i WHERE i.appointment_id = a.id), '') AS services,
         -- same rounding as withoutTax() in shared/gst.ts: half up, line by line
         coalesce((SELECT sum((i.discount_paise * 20000 + 10000 + i.tax_rate_bp) / (2 * (10000 + i.tax_rate_bp))) FROM appointment_items i WHERE i.appointment_id = a.id), 0) AS discount_ex_tax,
         coalesce((SELECT sum(i.taxable_paise) FROM appointment_items i WHERE i.appointment_id = a.id), 0) AS taxable,
         coalesce((SELECT sum(i.cgst_paise + i.sgst_paise) FROM appointment_items i WHERE i.appointment_id = a.id), 0) AS tax,
         coalesce((SELECT sum(i.total_paise) FROM appointment_items i WHERE i.appointment_id = a.id), 0) AS total,
         EXISTS (SELECT 1 FROM invoices v WHERE v.appointment_id = a.id AND v.status = 'issued') AS billed
    FROM appointments a JOIN patients p ON p.id = a.patient_id JOIN doctors d ON d.id = a.doctor_id`

function toDayAppointment(r: ApptRow, today: string): DayAppointment {
  return {
    id: r.id,
    refNo: r.ref_no,
    startsAt: r.starts_at,
    durationMin: r.duration_min,
    status: r.status,
    remarks: r.remarks,
    patient: { id: r.patient_id, patientCode: r.patient_code, fullName: r.full_name, gender: r.gender, age: currentAge(r, today), mobile: r.mobile },
    services: r.services,
    discountExTaxPaise: r.discount_ex_tax,
    taxablePaise: r.taxable,
    taxPaise: r.tax,
    totalPaise: r.total,
    billed: r.billed === 1
  }
}

function checkDate(date: unknown, now: Date): string {
  const day = date === undefined || date === null || date === '' ? istDate(now) : date
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) {
    throw new AppError('INVALID', 'Choose a date')
  }
  return day
}

/** Every appointment on one IST calendar day, in time order, with counts per status. */
export function daySchedule(db: Database, date: unknown, now = new Date()): DaySchedule {
  const day = checkDate(date, now)
  const { start, end } = istDayBoundsUtc(day)
  return { date: day, ...appointmentsBetween(db, start, end, now) }
}

/** Appointments between two instants, in time order, with counts per status. */
export function appointmentsBetween(db: Database, start: string, end: string, now: Date): Omit<DaySchedule, 'date'> {
  const rows = db.prepare(`${APPT_SELECT} WHERE a.starts_at >= ? AND a.starts_at < ? ORDER BY a.starts_at, a.id`).all(start, end) as ApptRow[]
  const counts: Record<AppointmentStatus, number> = { booked: 0, checked_in: 0, completed: 0, cancelled: 0, no_show: 0 }
  const today = istDate(now)
  const appointments = rows.map((r) => {
    counts[r.status]++
    return toDayAppointment(r, today)
  })
  return { appointments, counts }
}

/** Seven days from `date` (for the week view). */
export function weekSchedule(db: Database, date: unknown, now = new Date()): DaySchedule[] {
  const first = checkDate(date, now)
  return Array.from({ length: 7 }, (_, i) => daySchedule(db, addDays(first, i), now))
}

/** Completed visits with services not yet billed, newest first. */
export function unbilledVisits(db: Database, now = new Date()): DayAppointment[] {
  const today = istDate(now)
  return (
    db
      .prepare(
        `${APPT_SELECT} WHERE a.status = 'completed'
            AND EXISTS (SELECT 1 FROM appointment_items i WHERE i.appointment_id = a.id AND i.invoice_id IS NULL)
          ORDER BY a.starts_at DESC LIMIT 200`
      )
      .all() as ApptRow[]
  ).map((r) => toDayAppointment(r, today))
}

export function getAppointment(db: Database, apptId: number, now = new Date()): AppointmentDetail {
  const r = db.prepare(`${APPT_SELECT} WHERE a.id = ?`).get(apptId) as ApptRow | undefined
  if (!r) throw new AppError('NOT_FOUND', 'Appointment not found')
  const lines = (
    db.prepare('SELECT * FROM appointment_items WHERE appointment_id = ? ORDER BY id').all(apptId) as Array<{
      id: number
      service_id: number | null
      name_snapshot: string
      area: string | null
      sac_snapshot: string | null
      category: 'consultation' | 'procedure'
      qty: number
      unit_price_paise: number
      discount_type: 'pct' | 'flat' | null
      discount_value: number | null
      discount_paise: number
      taxable_paise: number
      tax_rate_bp: number
      cgst_paise: number
      sgst_paise: number
      total_paise: number
      invoice_id: number | null
    }>
  ).map(
    (l): VisitLine => ({
      id: l.id,
      serviceId: l.service_id,
      name: l.name_snapshot,
      area: l.area,
      hsn: l.sac_snapshot,
      category: l.category,
      qty: l.qty,
      unitPricePaise: l.unit_price_paise,
      discountType: l.discount_type,
      discountValue: l.discount_value,
      discountPaise: l.discount_paise,
      taxablePaise: l.taxable_paise,
      taxRateBp: l.tax_rate_bp,
      taxPaise: l.cgst_paise + l.sgst_paise,
      totalPaise: l.total_paise,
      billed: l.invoice_id !== null
    })
  )
  return {
    ...toDayAppointment(r, istDate(now)),
    doctor: { id: r.doctor_id, fullName: r.doctor_name },
    checkedInAt: r.checked_in_at,
    completedAt: r.completed_at,
    cancelledAt: r.cancelled_at,
    cancelReason: r.cancel_reason,
    lines,
    invoiceId: (db.prepare("SELECT id FROM invoices WHERE appointment_id = ? AND status = 'issued'").get(apptId) as { id: number } | undefined)?.id ?? null
  }
}

// Visit lines -------------------------------------------------------------------------------------

interface CleanLine {
  serviceId: number
  name: string
  area: string | null
  category: 'consultation' | 'procedure'
  purpose: 'therapeutic' | 'cosmetic'
  sac: string | null
  qty: number
  unitPricePaise: number
  discount: Discount | null
  taxRateBp: number
}

function cleanLines(db: Database, user: SessionUser, input: unknown): CleanLine[] {
  if (!Array.isArray(input) || input.length === 0) throw new AppError('INVALID', 'Add at least one service')
  if (input.length > 30) throw new AppError('INVALID', 'Too many services on one visit')
  const rules = billingRules(db, user)
  return input.map((raw, index) => {
    const l = obj(raw, 'service line')
    const label = `Line ${index + 1}`
    const svc = db
      .prepare(
        `SELECT s.*, t.rate_bp FROM services s JOIN tax_rates t ON t.id = s.default_tax_rate_id WHERE s.id = ? AND s.active = 1`
      )
      .get(validId(l.serviceId, 'service')) as
      | { id: number; name: string; category: 'consultation' | 'procedure'; default_purpose: 'therapeutic' | 'cosmetic'; sac_code: string | null; base_price_paise: number; is_other: number; areas: string; rate_bp: number }
      | undefined
    if (!svc) throw new AppError('INVALID', `${label}: that service is no longer offered`)
    const qty = int(l.qty ?? 1, `${label} quantity`, 1, 999)

    let name = svc.name
    let unitPricePaise = svc.base_price_paise
    let sac = svc.sac_code
    let taxRateBp = svc.rate_bp
    let purpose = svc.default_purpose
    const areas = JSON.parse(svc.areas) as ServiceArea[]
    const area = areas.find((a) => a.name === l.area) ?? null
    if (areas.length > 0) {
      if (!area) throw new AppError('INVALID', `${label} (${svc.name}): choose the type or area`)
      name = `${svc.name} – ${area.name}`
      unitPricePaise = area.pricePaise
      sac = area.hsn ?? sac
      taxRateBp = area.taxRateBp ?? taxRateBp
      purpose = taxRateBp > 0 ? 'cosmetic' : 'therapeutic'
    }
    if (svc.is_other) {
      if (!rules.otherAllowed) throw new AppError('FORBIDDEN', 'Only an administrator can add an “Other” service')
      name = text(l.name, `${label}: name of the service`, { max: 80 })
      unitPricePaise = int(l.pricePaise, `${label}: price in paise`, 0, 100_000_000)
      sac = hsnCode(l.hsn, `${label}: HSN/SAC number`)
      taxRateBp = gstRate(l.taxRateBp ?? 0, `${label}: GST`)
      purpose = taxRateBp > 0 ? 'cosmetic' : 'therapeutic'
    }

    let discount: Discount | null = null
    if (l.discount !== null && l.discount !== undefined) {
      const d = obj(l.discount, 'discount')
      const type = oneOf(d.type, 'Discount type', ['pct', 'flat'] as const)
      discount = type === 'pct' ? { type, bp: int(d.bp, `${label}: discount %`, 0, 10000) } : { type, paise: int(d.paise, `${label}: discount`, 0, 100_000_000) }
      if ((discount.type === 'pct' && discount.bp === 0) || (discount.type === 'flat' && discount.paise === 0)) discount = null
    }

    let amounts
    try {
      amounts = computeLine({ unitPricePaise, qty, discount, taxRateBp })
    } catch (error) {
      if (error instanceof BillingError) throw new AppError('INVALID', `${label} (${name}): ${error.message}`)
      throw error
    }
    if (rules.maxDiscountBp !== null && amounts.discountPaise * 10000 > amounts.grossPaise * rules.maxDiscountBp) {
      throw new AppError(
        'FORBIDDEN',
        `${name}: discount of ${formatRupees(amounts.discountPaise)} is more than the ${rules.maxDiscountBp / 100}% reception can give. Ask the administrator.`
      )
    }
    return { serviceId: svc.id, name, area: area?.name ?? null, category: svc.category, purpose, sac, qty, unitPricePaise, discount, taxRateBp }
  })
}

function insertLines(db: Database, user: SessionUser, apptId: number, lines: CleanLine[], performed: boolean): void {
  const insert = db.prepare(
    `INSERT INTO appointment_items (appointment_id, service_id, name_snapshot, area, category, purpose, sac_snapshot, qty, unit_price_paise,
       gross_paise, discount_type, discount_value, discount_paise, taxable_paise, tax_rate_bp, cgst_paise, sgst_paise, total_paise, performed, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  for (const l of lines) {
    const a = computeLine({ unitPricePaise: l.unitPricePaise, qty: l.qty, discount: l.discount, taxRateBp: l.taxRateBp })
    insert.run(
      apptId,
      l.serviceId,
      l.name,
      l.area,
      l.category,
      l.purpose,
      l.sac,
      l.qty,
      l.unitPricePaise,
      a.grossPaise,
      l.discount?.type ?? null,
      l.discount ? (l.discount.type === 'pct' ? l.discount.bp : l.discount.paise) : null,
      a.discountPaise,
      a.taxablePaise,
      l.taxRateBp,
      a.cgstPaise,
      a.sgstPaise,
      a.totalPaise,
      performed ? 1 : 0,
      user.id
    )
  }
}

function lineSummary(lines: CleanLine[]): string {
  return lines.map((l) => `${l.name}${l.qty > 1 ? ` ×${l.qty}` : ''}`).join(', ')
}

// Booking ---------------------------------------------------------------------------------------------

function nextRef(db: Database, date: string): string {
  const prefix = formatAppointmentRef(date, 0).slice(0, -3)
  const row = db
    .prepare(`SELECT max(CAST(substr(ref_no, length(?) + 1) AS INTEGER)) AS n FROM appointments WHERE ref_no LIKE ? || '%'`)
    .get(prefix, prefix) as { n: number | null }
  return formatAppointmentRef(date, (row.n ?? 0) + 1)
}

interface CleanWhen {
  date: string
  time: string
  startsAt: string
  durationMin: number
}

function cleanWhen(i: Record<string, unknown>, now: Date): CleanWhen {
  const date = checkDate(i.date, now)
  if (typeof i.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(i.time)) throw new AppError('INVALID', 'Choose a time')
  if (date < istDate(now)) throw new AppError('INVALID', 'That date has passed. Choose today or a later date.')
  return { date, time: i.time, startsAt: istToUtc(date, i.time), durationMin: int(i.durationMin ?? 15, 'Duration', 5, 480) }
}

/**
 * Books a visit. If the patient already has an active appointment that day, nothing is saved and
 * it comes back (code DUPLICATE) so the desk can confirm.
 */
export function bookAppointment(
  db: Database,
  user: SessionUser,
  input: unknown,
  opts: { confirmedSameDay?: boolean; now?: Date } = {}
): AppointmentDetail {
  const now = opts.now ?? new Date()
  const i = obj(input, 'booking')
  const patientId = validId(i.patientId, 'patient')
  const doctorId = validId(i.doctorId, 'doctor')
  const when = cleanWhen(i, now)
  const remarks = optionalText(i.remarks, 'Remarks', 300)
  const lines = cleanLines(db, user, i.lines)

  const apptId = db.transaction(() => {
    const patient = db.prepare('SELECT id, full_name FROM patients WHERE id = ? AND merged_into_id IS NULL').get(patientId) as
      | { id: number; full_name: string }
      | undefined
    if (!patient) throw new AppError('NOT_FOUND', 'Patient not found')
    if (!db.prepare('SELECT 1 FROM doctors WHERE id = ? AND active = 1').get(doctorId)) throw new AppError('INVALID', 'Choose a doctor')

    if (!opts.confirmedSameDay) {
      const { start, end } = istDayBoundsUtc(when.date)
      const same = db
        .prepare(
          `SELECT ref_no, starts_at FROM appointments
            WHERE patient_id = ? AND starts_at >= ? AND starts_at < ? AND status IN ('booked', 'checked_in', 'completed')`
        )
        .all(patientId, start, end) as Array<{ ref_no: string; starts_at: string }>
      if (same.length) {
        throw new AppError('DUPLICATE', `${patient.full_name} already has an appointment that day`, same.map((s) => ({ refNo: s.ref_no, startsAt: s.starts_at })))
      }
    }

    const refNo = nextRef(db, when.date)
    const id = db
      .prepare('INSERT INTO appointments (ref_no, patient_id, doctor_id, starts_at, duration_min, status, remarks, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(refNo, patientId, doctorId, when.startsAt, when.durationMin, 'booked', remarks, user.id).lastInsertRowid as number
    insertLines(db, user, id, lines, false)
    audit(db, {
      userId: user.id,
      action: 'appointment.book',
      entity: 'appointment',
      entityId: id,
      after: { refNo, patientId, doctorId, startsAt: when.startsAt, durationMin: when.durationMin, services: lineSummary(lines), remarks }
    })
    return id
  })()
  return getAppointment(db, apptId, now)
}

/** Replaces the services on a visit. Not allowed once any line is on an invoice, or after cancellation. */
export function updateVisitLines(db: Database, user: SessionUser, apptId: number, input: unknown, now = new Date()): AppointmentDetail {
  const lines = cleanLines(db, user, input)
  db.transaction(() => {
    const appt = db.prepare('SELECT status FROM appointments WHERE id = ?').get(apptId) as { status: AppointmentStatus } | undefined
    if (!appt) throw new AppError('NOT_FOUND', 'Appointment not found')
    if (appt.status === 'cancelled' || appt.status === 'no_show') throw new AppError('CONFLICT', 'Services can’t be changed on a cancelled or missed appointment')
    const billed = db.prepare('SELECT 1 FROM appointment_items WHERE appointment_id = ? AND invoice_id IS NOT NULL').get(apptId)
    if (billed) throw new AppError('CONFLICT', 'This visit has been billed. Cancel the bill first to change its services.')
    const before = db.prepare('SELECT name_snapshot, qty, total_paise FROM appointment_items WHERE appointment_id = ? ORDER BY id').all(apptId)
    db.prepare('DELETE FROM appointment_items WHERE appointment_id = ?').run(apptId)
    insertLines(db, user, apptId, lines, appt.status === 'completed')
    audit(db, { userId: user.id, action: 'appointment.update_services', entity: 'appointment', entityId: apptId, before, after: lineSummary(lines) })
  })()
  return getAppointment(db, apptId, now)
}

/** Moves a booked appointment to another time (and day: it then gets that day's reference number). */
export function rescheduleAppointment(db: Database, user: SessionUser, apptId: number, input: unknown, now = new Date()): AppointmentDetail {
  const i = obj(input, 'new time')
  const when = cleanWhen(i, now)
  const remarks = i.remarks === undefined ? undefined : optionalText(i.remarks, 'Remarks', 300)
  db.transaction(() => {
    const before = db.prepare('SELECT ref_no, starts_at, duration_min, status, remarks FROM appointments WHERE id = ?').get(apptId) as
      | { ref_no: string; starts_at: string; duration_min: number; status: AppointmentStatus; remarks: string | null }
      | undefined
    if (!before) throw new AppError('NOT_FOUND', 'Appointment not found')
    if (before.status !== 'booked') throw new AppError('CONFLICT', 'Only an appointment that is still booked can be moved')
    const sameDay = istDate(new Date(before.starts_at)) === when.date
    const refNo = sameDay ? before.ref_no : nextRef(db, when.date)
    db.prepare('UPDATE appointments SET starts_at = ?, duration_min = ?, ref_no = ?, remarks = ? WHERE id = ?').run(
      when.startsAt,
      when.durationMin,
      refNo,
      remarks === undefined ? before.remarks : remarks,
      apptId
    )
    audit(db, {
      userId: user.id,
      action: 'appointment.reschedule',
      entity: 'appointment',
      entityId: apptId,
      before: { refNo: before.ref_no, startsAt: before.starts_at, durationMin: before.duration_min },
      after: { refNo, startsAt: when.startsAt, durationMin: when.durationMin }
    })
  })()
  return getAppointment(db, apptId, now)
}

// Status ---------------------------------------------------------------------------------------------

const ACTIONS: readonly StatusAction[] = ['check_in', 'complete', 'no_show', 'cancel', 'undo']

export function changeStatus(db: Database, user: SessionUser, apptId: number, actionInput: unknown, reasonInput?: unknown, now = new Date()): AppointmentDetail {
  const action = oneOf(actionInput, 'action', ACTIONS)
  const at = now.toISOString()
  db.transaction(() => {
    const a = db.prepare('SELECT status, starts_at, checked_in_at FROM appointments WHERE id = ?').get(apptId) as
      | { status: AppointmentStatus; starts_at: string; checked_in_at: string | null }
      | undefined
    if (!a) throw new AppError('NOT_FOUND', 'Appointment not found')
    if (!allowedActions(a.status).includes(action)) throw new AppError('CONFLICT', 'That can’t be done to this appointment now. Refresh and try again.')
    const apptDay = istDate(new Date(a.starts_at))
    const today = istDate(now)
    let reason: string | null = null
    let to: AppointmentStatus

    switch (action) {
      case 'check_in':
        if (apptDay > today) throw new AppError('CONFLICT', 'This appointment is on a later day. Move it to today first.')
        db.prepare("UPDATE appointments SET status = 'checked_in', checked_in_at = ? WHERE id = ?").run(at, apptId)
        to = 'checked_in'
        break
      case 'complete':
        if (apptDay > today) throw new AppError('CONFLICT', 'This appointment is on a later day. Move it to today first.')
        db.prepare("UPDATE appointments SET status = 'completed', checked_in_at = coalesce(checked_in_at, ?), completed_at = ? WHERE id = ?").run(at, at, apptId)
        db.prepare('UPDATE appointment_items SET performed = 1 WHERE appointment_id = ? AND invoice_id IS NULL').run(apptId)
        to = 'completed'
        break
      case 'no_show':
        if (a.starts_at > at) throw new AppError('CONFLICT', 'You can mark a no-show only after the appointment time.')
        db.prepare("UPDATE appointments SET status = 'no_show' WHERE id = ?").run(apptId)
        to = 'no_show'
        break
      case 'cancel':
        reason = text(reasonInput, 'Reason for cancelling', { max: 200 })
        if (db.prepare('SELECT 1 FROM appointment_items WHERE appointment_id = ? AND invoice_id IS NOT NULL').get(apptId)) {
          throw new AppError('CONFLICT', 'This visit has been billed. Cancel the bill first.')
        }
        db.prepare("UPDATE appointments SET status = 'cancelled', cancelled_at = ?, cancel_reason = ? WHERE id = ?").run(at, reason, apptId)
        to = 'cancelled'
        break
      case 'undo':
        if (a.status === 'completed') {
          if (db.prepare('SELECT 1 FROM appointment_items WHERE appointment_id = ? AND invoice_id IS NOT NULL').get(apptId)) {
            throw new AppError('CONFLICT', 'This visit has been billed and can’t be reopened.')
          }
          db.prepare("UPDATE appointments SET status = 'checked_in', completed_at = NULL WHERE id = ?").run(apptId)
          db.prepare('UPDATE appointment_items SET performed = 0 WHERE appointment_id = ?').run(apptId)
          to = 'checked_in'
        } else {
          if (db.prepare('SELECT 1 FROM appointment_items WHERE appointment_id = ? AND invoice_id IS NOT NULL').get(apptId)) {
            throw new AppError('CONFLICT', 'This visit has been billed, so the check-in can’t be undone. Cancel the bill first.')
          }
          db.prepare("UPDATE appointments SET status = 'booked', checked_in_at = NULL WHERE id = ?").run(apptId)
          to = 'booked'
        }
        break
    }
    audit(db, { userId: user.id, action: `appointment.${action}`, entity: 'appointment', entityId: apptId, before: { status: a.status }, after: { status: to! }, reason })
  })()
  return getAppointment(db, apptId, now)
}

