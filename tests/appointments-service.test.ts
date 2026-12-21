import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { daySchedule } from '../src/main/services/appointments'
import { createPatient } from '../src/main/services/patients'
import { makeDb, receptionUser, type TestDb } from './helpers'

let t: TestDb
const NOW = new Date('2026-12-21T05:00:00Z') // 10:30 IST, 21 Dec

beforeEach(() => {
  t = makeDb()
  const desk = receptionUser(t.db)
  createPatient(t.db, desk, { fullName: 'Priya Sharma', gender: 'female', dob: '1990-05-14', age: null, mobile: '9848012345', whatsappConsent: false }, { now: NOW })
  t.db.exec(`
    INSERT INTO doctors (id, full_name) VALUES (1, 'Dr Test');
    INSERT INTO tax_rates (id, label, rate_bp, effective_from) VALUES (1, 'Exempt', 0, '2017-07-01');
    INSERT INTO services (id, category, name, base_price_paise, default_tax_rate_id, default_purpose) VALUES (1, 'consultation', 'New consultation', 80000, 1, 'therapeutic');
    -- 20 Dec 23:59 IST (belongs to the 20th), 21 Dec 00:00 IST, 21 Dec 18:00 IST, 22 Dec 00:00 IST
    INSERT INTO appointments (id, ref_no, patient_id, doctor_id, starts_at, status) VALUES
      (1, 'A-1', 1, 1, '2026-12-20T18:29:00.000Z', 'booked'),
      (2, 'A-2', 1, 1, '2026-12-20T18:30:00.000Z', 'booked'),
      (3, 'A-3', 1, 1, '2026-12-21T12:30:00.000Z', 'booked'),
      (4, 'A-4', 1, 1, '2026-12-21T18:30:00.000Z', 'booked');
    UPDATE appointments SET status = 'completed', completed_at = '2026-12-21T01:00:00Z' WHERE id = 2;
    INSERT INTO appointment_items (appointment_id, service_id, name_snapshot, category, purpose, qty, unit_price_paise, gross_paise, discount_paise, taxable_paise, tax_rate_bp, cgst_paise, sgst_paise, total_paise)
      VALUES (2, 1, 'New consultation', 'consultation', 'therapeutic', 1, 80000, 80000, 0, 80000, 0, 0, 0, 80000);
  `)
})
afterEach(() => t.close())

describe('daySchedule', () => {
  it('returns only the IST calendar day, in time order, with patient and services', () => {
    const day = daySchedule(t.db, '2026-12-21', NOW)
    expect(day.appointments.map((a) => a.refNo)).toEqual(['A-2', 'A-3'])
    expect(day.appointments[0]).toMatchObject({ status: 'completed', services: 'New consultation', totalPaise: 80000 })
    expect(day.appointments[0].patient).toMatchObject({ fullName: 'Priya Sharma', patientCode: 'DC-000001', age: 36 })
    expect(day.counts).toEqual({ booked: 1, checked_in: 0, completed: 1, cancelled: 0, no_show: 0 })
  })

  it('defaults to today in IST', () => {
    expect(daySchedule(t.db, '', NOW).date).toBe('2026-12-21')
  })

  it('rejects a malformed date', () => {
    expect(() => daySchedule(t.db, '21/12/2026', NOW)).toThrow('Choose a date')
  })
})
