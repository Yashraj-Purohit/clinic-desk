import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  allowedActions,
  bookAppointment,
  bookingOptions,
  changeStatus,
  daySchedule,
  getAppointment,
  rescheduleAppointment,
  updateVisitLines,
  weekSchedule
} from '../src/main/services/appointments'
import { createPatient } from '../src/main/services/patients'
import { auditActions, makeDb, receptionUser, type TestDb } from './helpers'
import type { SessionUser } from '@shared/auth'
import type { AppointmentStatus } from '@shared/appointments'

let t: TestDb
let desk: SessionUser
let admin: SessionUser
const NOW = new Date('2026-12-21T05:00:00Z') // Monday 21 Dec, 10:30 IST
const LATER = new Date('2026-12-21T09:00:00Z') // 14:30 IST

const CONSULT = 1
const PEEL = 2
const OTHER = 3

function setup() {
  t = makeDb()
  desk = receptionUser(t.db)
  const adminId = t.db.prepare("INSERT INTO users (username, full_name, password_hash, role) VALUES ('boss', 'Boss', 'x', 'admin')").run().lastInsertRowid as number
  admin = { id: adminId, username: 'boss', fullName: 'Boss', role: 'admin' }
  createPatient(t.db, desk, { fullName: 'Priya Sharma', gender: 'female', dob: '1990-05-14', age: null, mobile: '9848012345', whatsappConsent: false }, { now: NOW })
  createPatient(t.db, desk, { fullName: 'Ravi Kumar', gender: 'male', dob: null, age: 40, mobile: '9000000001', whatsappConsent: false }, { now: NOW })
  t.db.exec(`
    INSERT INTO doctors (id, full_name) VALUES (1, 'Dr Test');
    INSERT INTO tax_rates (id, label, rate_bp, effective_from) VALUES (1, 'Exempt', 0, '2017-07-01'), (2, 'Cosmetic', 500, '2025-09-22');
    INSERT INTO services (id, category, name, base_price_paise, default_tax_rate_id, default_purpose, is_other, sac_code) VALUES
      (1, 'consultation', 'New consultation', 80000, 1, 'therapeutic', 0, '9993'),
      (2, 'procedure', 'Chemical peeling', 200000, 2, 'cosmetic', 0, '999722'),
      (3, 'procedure', 'Other', 0, 1, 'therapeutic', 1, '9993');
  `)
}

const booking = (over: Record<string, unknown> = {}) => ({
  patientId: 1,
  doctorId: 1,
  date: '2026-12-21',
  time: '11:00',
  durationMin: 15,
  remarks: null,
  lines: [{ serviceId: CONSULT, qty: 1, discount: null }],
  ...over
})

beforeEach(setup)
afterEach(() => t.close())

describe('booking', () => {
  it('books a visit with a per-day reference, IST time and priced lines', () => {
    const a = bookAppointment(t.db, desk, booking({ lines: [{ serviceId: CONSULT, qty: 1, discount: null }, { serviceId: PEEL, qty: 1, discount: { type: 'pct', bp: 1000 } }] }), { now: NOW })
    expect(a).toMatchObject({ refNo: 'A-261221-001', startsAt: '2026-12-21T05:30:00.000Z', status: 'booked', totalPaise: 80000 + 189000 })
    expect(a.lines.map((l) => [l.name, l.discountPaise, l.taxPaise, l.totalPaise])).toEqual([
      ['New consultation', 0, 0, 80000],
      ['Chemical peeling', 20000, 9000, 189000]
    ])
    const b = bookAppointment(t.db, desk, booking({ patientId: 2, time: '11:00' }), { now: NOW })
    expect(b.refNo).toBe('A-261221-002')
    expect(auditActions(t.db)).toContain('appointment.book')
  })

  it('asks before booking the same patient twice on one day', () => {
    bookAppointment(t.db, desk, booking(), { now: NOW })
    expect(() => bookAppointment(t.db, desk, booking({ time: '16:00' }), { now: NOW })).toThrow(/already has an appointment/)
    expect(bookAppointment(t.db, desk, booking({ time: '16:00' }), { now: NOW, confirmedSameDay: true }).refNo).toBe('A-261221-002')
  })

  it.each([
    [{ date: '2026-12-20' }, 'passed'],
    [{ time: '25:00' }, 'Choose a time'],
    [{ lines: [] }, 'at least one service'],
    [{ lines: [{ serviceId: 99, qty: 1, discount: null }] }, 'no longer offered'],
    [{ patientId: 99 }, 'Patient not found'],
    [{ lines: [{ serviceId: CONSULT, qty: 0, discount: null }] }, 'quantity'],
    [{ lines: [{ serviceId: CONSULT, qty: 1, discount: { type: 'flat', paise: 90000 } }] }, 'more than the price']
  ])('rejects %o', (over, message) => {
    expect(() => bookAppointment(t.db, admin, booking(over), { now: NOW })).toThrow(message)
  })

  it('limits reception discounts to 10% by default, but not administrators', () => {
    const big = { lines: [{ serviceId: PEEL, qty: 1, discount: { type: 'pct', bp: 2000 } }] }
    expect(() => bookAppointment(t.db, desk, booking(big), { now: NOW })).toThrow(/more than the 10% reception can give/)
    expect(() => bookAppointment(t.db, desk, booking({ lines: [{ serviceId: PEEL, qty: 1, discount: { type: 'flat', paise: 20001 } }] }), { now: NOW })).toThrow(/10%/)
    expect(bookAppointment(t.db, admin, booking(big), { now: NOW }).lines[0].discountPaise).toBe(40000)
  })

  it('takes a typed name and price for “Other”, and can be switched off for reception', () => {
    const other = { lines: [{ serviceId: OTHER, qty: 2, discount: null, name: 'Wart removal', pricePaise: 150000 }] }
    expect(bookAppointment(t.db, desk, booking(other), { now: NOW }).lines[0]).toMatchObject({ name: 'Wart removal', unitPricePaise: 150000, totalPaise: 300000 })
    t.db.prepare("INSERT INTO settings (key, value) VALUES ('reception_other_allowed', 'false')").run()
    expect(() => bookAppointment(t.db, desk, booking({ ...other, patientId: 2 }), { now: NOW })).toThrow(/administrator/)
    expect(() => bookAppointment(t.db, admin, booking({ lines: [{ serviceId: OTHER, qty: 1, discount: null }] }), { now: NOW })).toThrow(/name of the service/)
  })

  it('keeps the price a visit was booked at when the service price changes later', () => {
    const a = bookAppointment(t.db, desk, booking(), { now: NOW })
    t.db.prepare('UPDATE services SET base_price_paise = 99900 WHERE id = ?').run(CONSULT)
    expect(getAppointment(t.db, a.id, NOW).lines[0].unitPricePaise).toBe(80000)
  })

  it('offers options matching the user’s role', () => {
    expect(bookingOptions(t.db, desk).rules).toEqual({ maxDiscountBp: 1000, otherAllowed: true })
    expect(bookingOptions(t.db, admin).rules).toEqual({ maxDiscountBp: null, otherAllowed: true })
    expect(bookingOptions(t.db, desk).services.map((s) => s.name)).toEqual(['New consultation', 'Chemical peeling', 'Other'])
    expect(bookingOptions(t.db, desk).hours).toEqual({ start: '10:00', end: '20:00', slotMin: 15 })
  })
})

describe('status changes', () => {
  let id: number
  beforeEach(() => {
    id = bookAppointment(t.db, desk, booking(), { now: NOW }).id
  })
  const status = () => getAppointment(t.db, id, NOW).status

  it('checks in, completes (marking services done) and can be undone step by step', () => {
    changeStatus(t.db, desk, id, 'check_in', undefined, NOW)
    expect(status()).toBe('checked_in')
    const done = changeStatus(t.db, desk, id, 'complete', undefined, LATER)
    expect(done).toMatchObject({ status: 'completed', completedAt: LATER.toISOString() })
    expect(t.db.prepare('SELECT performed FROM appointment_items WHERE appointment_id = ?').all(id)).toEqual([{ performed: 1 }])
    changeStatus(t.db, desk, id, 'undo', undefined, LATER)
    expect(status()).toBe('checked_in')
    changeStatus(t.db, desk, id, 'undo', undefined, LATER)
    expect(status()).toBe('booked')
    expect(auditActions(t.db).filter((a) => a.startsWith('appointment.'))).toEqual([
      'appointment.book',
      'appointment.check_in',
      'appointment.complete',
      'appointment.undo',
      'appointment.undo'
    ])
  })

  it('completes straight from booked (the doctor saw them; nobody pressed check-in)', () => {
    expect(changeStatus(t.db, desk, id, 'complete', undefined, LATER).checkedInAt).toBe(LATER.toISOString())
  })

  it('needs a reason to cancel, and a cancelled appointment stays cancelled', () => {
    expect(() => changeStatus(t.db, desk, id, 'cancel', '  ', NOW)).toThrow('Reason for cancelling is required')
    expect(changeStatus(t.db, desk, id, 'cancel', 'Patient travelling', NOW)).toMatchObject({ status: 'cancelled', cancelReason: 'Patient travelling' })
    expect(() => changeStatus(t.db, desk, id, 'undo', undefined, NOW)).toThrow(/can’t be done/)
  })

  it('allows a no-show only after the appointment time', () => {
    expect(() => changeStatus(t.db, desk, id, 'no_show', undefined, NOW)).toThrow(/after the appointment time/)
    expect(changeStatus(t.db, desk, id, 'no_show', undefined, LATER).status).toBe('no_show')
  })

  it('won’t check in an appointment on a later day', () => {
    const future = bookAppointment(t.db, desk, booking({ patientId: 2, date: '2026-12-24' }), { now: NOW })
    expect(() => changeStatus(t.db, desk, future.id, 'check_in', undefined, NOW)).toThrow(/later day/)
  })

  it.each<[AppointmentStatus, string[]]>([
    ['booked', ['check_in', 'complete', 'no_show', 'cancel']],
    ['checked_in', ['complete', 'cancel', 'undo']],
    ['completed', ['undo']],
    ['no_show', ['undo']],
    ['cancelled', []]
  ])('%s allows %o', (s, actions) => {
    expect(allowedActions(s)).toEqual(actions)
  })
})

describe('rescheduling and changing services', () => {
  it('moves a booked visit; a new day gets that day’s reference', () => {
    const a = bookAppointment(t.db, desk, booking(), { now: NOW })
    expect(rescheduleAppointment(t.db, desk, a.id, { date: '2026-12-21', time: '17:15', durationMin: 30 }, NOW)).toMatchObject({
      refNo: 'A-261221-001',
      startsAt: '2026-12-21T11:45:00.000Z',
      durationMin: 30
    })
    expect(rescheduleAppointment(t.db, desk, a.id, { date: '2026-12-23', time: '10:00' }, NOW).refNo).toBe('A-261223-001')
    changeStatus(t.db, desk, a.id, 'cancel', 'Changed mind', NOW)
    expect(() => rescheduleAppointment(t.db, desk, a.id, { date: '2026-12-24', time: '10:00' }, NOW)).toThrow(/still booked/)
  })

  it('replaces the services on a visit, and refuses once billed', () => {
    const a = bookAppointment(t.db, desk, booking(), { now: NOW })
    const changed = updateVisitLines(t.db, desk, a.id, [{ serviceId: CONSULT, qty: 1, discount: null }, { serviceId: PEEL, qty: 1, discount: null }], NOW)
    expect(changed.lines.map((l) => l.name)).toEqual(['New consultation', 'Chemical peeling'])
    expect(changed.totalPaise).toBe(80000 + 210000)
    // Bill it (directly, until the billing module exists) and try again.
    t.db.exec(`INSERT INTO invoices (id, invoice_no, fy, seq, appointment_id, patient_id, doc_type, patient_snapshot, clinic_snapshot, gross_paise, discount_paise,
      taxable_paise, cgst_paise, sgst_paise, round_off_paise, total_paise, issued_at) VALUES (1, 'DC/2026-27/00001', '2026-27', 1, ${a.id}, 1, 'tax_invoice', '{}', '{}',
      0, 0, 0, 0, 0, 0, 0, '2026-12-21T06:00:00Z')`)
    t.db.prepare('UPDATE appointment_items SET invoice_id = 1 WHERE appointment_id = ?').run(a.id)
    expect(() => updateVisitLines(t.db, desk, a.id, [{ serviceId: CONSULT, qty: 1, discount: null }], NOW)).toThrow(/billed/)
  })
})

describe('schedules', () => {
  beforeEach(() => {
    bookAppointment(t.db, desk, booking({ time: '10:00' }), { now: NOW })
    bookAppointment(t.db, desk, booking({ patientId: 2, time: '23:45' }), { now: NOW })
    bookAppointment(t.db, desk, booking({ patientId: 2, date: '2026-12-22', time: '00:00' }), { now: NOW })
  })

  it('splits days at IST midnight', () => {
    expect(daySchedule(t.db, '2026-12-21', NOW).appointments.map((a) => a.refNo)).toEqual(['A-261221-001', 'A-261221-002'])
    expect(daySchedule(t.db, '2026-12-22', NOW).appointments.map((a) => a.refNo)).toEqual(['A-261222-001'])
    expect(daySchedule(t.db, '', NOW).date).toBe('2026-12-21')
    expect(() => daySchedule(t.db, '21/12/2026', NOW)).toThrow('Choose a date')
  })

  it('returns seven days for the week view', () => {
    const week = weekSchedule(t.db, '2026-12-21', NOW)
    expect(week.map((d) => d.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'])
    expect(week.map((d) => d.appointments.length)).toEqual([2, 1, 0, 0, 0, 0, 0])
  })
})
