import { afterEach, beforeEach, expect, it } from 'vitest'
import { bookAppointment, changeStatus } from '../src/main/services/appointments'
import { addPayment, cancelInvoice, issueInvoice, refundPayment } from '../src/main/services/billing'
import { closingCsv, closingReport } from '../src/main/services/reports'
import { makeDb, receptionUser, type TestDb } from './helpers'
import type { SessionUser } from '@shared/auth'

let t: TestDb
let desk: SessionUser
const D1 = new Date('2026-12-21T05:00:00Z')
const D2 = new Date('2026-12-22T05:00:00Z')

beforeEach(() => {
  t = makeDb()
  desk = receptionUser(t.db)
  t.db.exec(`
    INSERT INTO doctors (id, full_name) VALUES (1, 'Dr Test');
    INSERT INTO settings VALUES ('clinic_address', 'Test Road'), ('clinic_name', 'Sample Clinic');
    INSERT INTO tax_rates (id, label, rate_bp, effective_from) VALUES (1, 'Exempt', 0, '2017-07-01'), (2, 'Cosmetic', 500, '2025-09-22');
    INSERT INTO services (id, category, name, base_price_paise, default_tax_rate_id, default_purpose) VALUES
      (1, 'procedure', 'Peel', 150000, 2, 'cosmetic'), (2, 'consultation', 'Consultation', 70000, 1, 'therapeutic');
  `)
  for (const [n, fullName] of ['Asha Test', '=HYPERLINK("x")'].entries()) {
    t.db.prepare("INSERT INTO patients (patient_code, full_name, name_norm, age_at_registration, gender, mobile, mobile_norm, registered_at) VALUES (?, ?, 'x', 30, 'female', ?, ?, '2026-01-01')").run(`DC-00000${n + 1}`, fullName, `900000000${n}`, `900000000${n}`)
  }
})
afterEach(() => t.close())

function visit(patientId: number, time: string, day = D1, complete = true, discount: unknown = null): number {
  const lines = [{ serviceId: 1, qty: 2, discount }, { serviceId: 2, qty: 1, discount: null }]
  const id = bookAppointment(t.db, desk, { patientId, doctorId: 1, date: day.toISOString().slice(0, 10), time, durationMin: 15, remarks: null, lines }, { now: day, confirmedSameDay: true }).id
  if (complete) changeStatus(t.db, desk, id, 'complete', undefined, day)
  return id
}

it('separates booked, completed, billed and received', () => {
  issueInvoice(t.db, desk, visit(1, '11:00', D1, true, { type: 'pct', bp: 1000 }), { amountPaise: 100000, method: 'cash' }, D1)
  visit(2, '11:15')
  visit(1, '11:30', D1, false)
  const r = closingReport(t.db, '2026-12-21', '2026-12-21', D1)
  expect(r.counts).toMatchObject({ booked: 1, completed: 2 })
  // Billed: 3,000 less 10% + 700 = 3,400. Not billed: 3,700.
  expect(r.totals).toMatchObject({ patients: 2, consultations: 2, procedures: 4, billedPaise: 340000, unbilledVisits: 1, unbilledPaise: 370000, totalPaise: 710000, receivedPaise: 100000, outstandingPaise: 240000 })
  expect(r.rows.map((v) => [v.invoiceNo, v.receivedPaise, v.outstandingPaise, v.methods])).toEqual([['INV1', 100000, 240000, ['cash']], [null, 0, 0, []]])
  const s = r.totals
  expect(s.basePaise - s.discountPaise).toBe(s.afterDiscountPaise)
  expect(s.afterDiscountPaise + s.taxPaise + s.roundOffPaise).toBe(s.totalPaise)
})

it('includes a visit that is billed but not yet completed', () => {
  issueInvoice(t.db, desk, visit(1, '11:00', D1, false), { amountPaise: 370000, method: 'upi' }, D1)
  const r = closingReport(t.db, '2026-12-21', '2026-12-21', D1)
  expect(r.counts).toMatchObject({ checked_in: 1, completed: 0 })
  expect(r.totals).toMatchObject({ patients: 1, consultations: 1, procedures: 2, billedPaise: 370000, receivedPaise: 370000, unbilledVisits: 0 })
  expect(r.moneyNetPaise).toBe(r.totals.receivedPaise)
})

it('counts money on the day it changes hands, whichever visit it is for', () => {
  const invoice = issueInvoice(t.db, desk, visit(1, '11:00'), { amountPaise: 200000, method: 'cash' }, D1)
  addPayment(t.db, desk, invoice.id, { amountPaise: 170000, method: 'upi' }, D2)
  refundPayment(t.db, desk, invoice.id, { amountPaise: 50000, method: 'cash', note: 'Test' }, D2)
  const net = (from: string, to: string) => {
    const r = closingReport(t.db, from, to, D2)
    return [r.moneyNetPaise, r.moneyOtherVisitsPaise, r.totals.receivedPaise, ...r.money.map((m) => m.netPaise)]
  }
  expect(net('2026-12-21', '2026-12-21')).toEqual([200000, 0, 320000, 200000, 0, 0, 0])
  expect(net('2026-12-22', '2026-12-22')).toEqual([120000, 120000, 0, -50000, 170000, 0, 0])
  expect(net('2026-12-21', '2026-12-22')).toEqual([320000, 0, 320000, 150000, 170000, 0, 0])
  expect(closingReport(t.db, '2026-12-22', '2026-12-22', D2).money[0]).toEqual({ method: 'cash', inPaise: 0, refundPaise: 50000, netPaise: -50000 })
})

it('treats a visit whose invoice was cancelled as not billed', () => {
  const invoice = issueInvoice(t.db, desk, visit(1, '11:00'), null, D1)
  cancelInvoice(t.db, desk, invoice.id, 'Mistake', D1)
  expect(closingReport(t.db, '2026-12-21', '2026-12-21', D1).totals).toMatchObject({ billedPaise: 0, unbilledVisits: 1, outstandingPaise: 0 })
})

it('uses the Indian day, and refuses wrong or very long ranges', () => {
  addPayment(t.db, desk, issueInvoice(t.db, desk, visit(1, '11:00'), null, D1).id, { amountPaise: 100, method: 'card' }, new Date('2026-12-21T18:30:00Z'))
  expect(closingReport(t.db, '2026-12-21', '2026-12-21').moneyNetPaise).toBe(0)
  expect(closingReport(t.db, '2026-12-22', '2026-12-22').moneyNetPaise).toBe(100)
  expect(() => closingReport(t.db, '2026-12-22', '2026-12-21')).toThrow(/before the first/)
  expect(() => closingReport(t.db, '2026-01-01', '2026-12-21')).toThrow(/up to 92 days/)
  expect(() => closingReport(t.db, 'x', '2026-12-21')).toThrow(/Choose a date/)
})

it('writes a spreadsheet that can’t run a patient’s name as a formula', () => {
  visit(2, '11:00')
  const invoice = issueInvoice(t.db, desk, visit(1, '11:15'), { amountPaise: 1000, method: 'cash' }, D1)
  refundPayment(t.db, desk, invoice.id, { amountPaise: 1000, method: 'cash', note: 'Test' }, D2)
  const csv = closingCsv(closingReport(t.db, '2026-12-21', '2026-12-21', D1))
  expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
  expect(csv).toContain('"Peel, Consultation"')
  expect(csv).toContain('"Not billed"')
  expect(closingCsv(closingReport(t.db, '2026-12-22', '2026-12-22', D2))).toContain('"-10.00"')
})
