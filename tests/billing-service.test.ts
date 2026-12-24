import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bookAppointment, changeStatus, getAppointment, unbilledVisits, updateVisitLines } from '../src/main/services/appointments'
import { addPayment, cancelInvoice, getInvoice, issueInvoice, listInvoices, refundPayment } from '../src/main/services/billing'
import { getClinicSettings, saveClinicSettings } from '../src/main/services/clinic'
import { createPatient, updatePatient } from '../src/main/services/patients'
import { withoutTax } from '@shared/gst'
import { auditActions, makeDb, receptionUser, type TestDb } from './helpers'
import type { SessionUser } from '@shared/auth'

let t: TestDb
let desk: SessionUser
let visit: number
const NOW = new Date('2026-12-20T05:00:00Z')
const PATIENT = { fullName: 'Mr. Test Patient', gender: 'male', dob: null, age: 30, mobile: '9000000001', email: 'test@example.com', whatsappConsent: false }
const CLINIC = {
  clinicName: 'Sample Skin Clinic',
  addressLines: ['Sample Complex', 'Hyderabad, 500 000'],
  gstin: '36AAAAA0000A1Z5',
  doctorName: 'Dr Sample Rao',
  qualifications: 'MBBS MD',
  registrationNo: '00000',
  doctorPhone: '5550001234',
  logo: null,
  firstInvoiceNo: 12
}
const line = (serviceId: number) => ({ serviceId, qty: 1, discount: null })

function completedVisit(lines = [line(1), line(2), line(3)]): number {
  const id = bookAppointment(t.db, desk, { patientId: 1, doctorId: 1, date: '2026-12-20', time: '10:30', durationMin: 15, remarks: null, lines }, { now: NOW, confirmedSameDay: true }).id
  changeStatus(t.db, desk, id, 'complete', undefined, NOW)
  return id
}

beforeEach(() => {
  t = makeDb()
  desk = receptionUser(t.db)
  saveClinicSettings(t.db, desk, CLINIC)
  createPatient(t.db, desk, PATIENT, { now: NOW })
  // The three lines on the clinic's sample invoice.
  t.db.exec(`
    INSERT INTO tax_rates (id, label, rate_bp, effective_from) VALUES (1, 'Exempt', 0, '2017-07-01'), (2, 'Cosmetic', 500, '2025-09-22');
    INSERT INTO services (id, category, name, base_price_paise, default_tax_rate_id, default_purpose) VALUES
      (1, 'procedure', 'Chemical Peeling', 150000, 2, 'cosmetic'),
      (2, 'procedure', 'Co2 Laser For Acne Scars', 500000, 1, 'therapeutic'),
      (3, 'consultation', 'Consultation Charges', 70000, 1, 'therapeutic');
  `)
  visit = completedVisit()
})
afterEach(() => t.close())

describe('issuing', () => {
  it('reproduces the clinic’s sample invoice', () => {
    const inv = issueInvoice(t.db, desk, visit, { amountPaise: 720000, method: 'cash' }, NOW)
    expect(inv).toMatchObject({ invoiceNo: 'INV12', totalPaise: 720000, paidPaise: 720000, cgstPaise: 3571, sgstPaise: 3571, roundOffPaise: 0, paymentState: 'paid' })
    expect(inv.lines.map((l) => [l.name, l.cgstPaise, l.sgstPaise, l.qty, withoutTax(l.unitPricePaise, l.taxRateBp), l.discountPaise, l.totalPaise])).toEqual([
      ['Chemical Peeling', 3571, 3571, 1, 142857, 0, 150000],
      ['Co2 Laser For Acne Scars', 0, 0, 1, 500000, 0, 500000],
      ['Consultation Charges', 0, 0, 1, 70000, 0, 70000]
    ])
    expect(inv.payments).toMatchObject([{ receiptNo: 'RCPT1', method: 'cash', amountPaise: 720000 }])
    expect(inv.patient).toEqual({ code: 'DC-000001', name: 'Mr. Test Patient', mobile: '90000 00001', email: 'test@example.com' })
    expect(auditActions(t.db)).toEqual(expect.arrayContaining(['invoice.issue', 'payment.receive']))
  })

  it('bills a visit once, and numbers run on', () => {
    expect(unbilledVisits(t.db, NOW).map((a) => a.id)).toEqual([visit])
    issueInvoice(t.db, desk, visit, null, NOW)
    expect(unbilledVisits(t.db, NOW)).toEqual([])
    expect(() => issueInvoice(t.db, desk, visit, null, NOW)).toThrow(/already been billed/)
    expect(issueInvoice(t.db, desk, completedVisit(), null, new Date('2027-04-02T05:00:00Z')).invoiceNo).toBe('INV13')
  })

  it('checks a booked patient in when billed, and keeps it that way until the bill is cancelled', () => {
    const book = (date: string) =>
      bookAppointment(t.db, desk, { patientId: 1, doctorId: 1, date, time: '11:00', durationMin: 15, remarks: null, lines: [line(3)] }, { now: NOW, confirmedSameDay: true }).id
    const id = book('2026-12-20')
    const invoice = issueInvoice(t.db, desk, id, null, NOW)
    expect(getAppointment(t.db, id, NOW)).toMatchObject({ status: 'checked_in', checkedInAt: NOW.toISOString(), billed: true })
    expect(auditActions(t.db)).toContain('appointment.check_in')
    expect(() => changeStatus(t.db, desk, id, 'undo', undefined, NOW)).toThrow(/billed/)
    expect(() => changeStatus(t.db, desk, id, 'cancel', 'Left', NOW)).toThrow(/billed/)
    expect(changeStatus(t.db, desk, id, 'complete', undefined, NOW)).toMatchObject({ status: 'completed', billed: true })
    cancelInvoice(t.db, desk, invoice.id, 'Mistake', NOW)
    expect(getAppointment(t.db, id, NOW)).toMatchObject({ status: 'completed', billed: false })

    // Nothing is billed, and nobody is checked in, for a later day or a cancelled visit.
    const later = book('2026-12-22')
    expect(() => issueInvoice(t.db, desk, later, null, NOW)).toThrow(/later day/)
    expect(getAppointment(t.db, later, NOW)).toMatchObject({ status: 'booked', billed: false })
    changeStatus(t.db, desk, later, 'cancel', 'Test', NOW)
    expect(() => issueInvoice(t.db, desk, later, null, NOW)).toThrow(/cancelled or missed/)
  })

  it('breaks a visit waiting for its bill into base price, discount, GST and total', () => {
    updateVisitLines(t.db, { ...desk, role: 'admin' }, visit, [{ ...line(1), discount: { type: 'flat', paise: 15001 } }, { ...line(3), discount: { type: 'pct', bp: 1000 } }], NOW)
    const lines = getAppointment(t.db, visit, NOW).lines
    const [row] = unbilledVisits(t.db, NOW)
    expect(row.taxPaise).toBeGreaterThan(0)
    expect(row.discountExTaxPaise).toBe(lines.reduce((sum, l) => sum + withoutTax(l.discountPaise, l.taxRateBp), 0))
    expect(row.taxablePaise + row.taxPaise).toBe(row.totalPaise)
  })

  it('saves nothing when the payment is wrong', () => {
    expect(() => issueInvoice(t.db, desk, visit, { amountPaise: 720001, method: 'cash' }, NOW)).toThrow(/left to pay/)
    expect(t.db.prepare('SELECT count(*) n FROM invoices').get()).toEqual({ n: 0 })
    expect(getAppointment(t.db, visit, NOW).invoiceId).toBeNull()
  })

  it('keeps the patient and clinic details from the day it was made', () => {
    const { id } = issueInvoice(t.db, desk, visit, null, NOW)
    updatePatient(t.db, desk, 1, { ...PATIENT, fullName: 'New Name' }, NOW)
    saveClinicSettings(t.db, desk, { ...CLINIC, clinicName: 'Renamed Clinic' })
    expect(getInvoice(t.db, id)).toMatchObject({ patientName: 'Mr. Test Patient', clinic: { clinicName: 'Sample Skin Clinic' } })
  })
})

describe('payments, refunds and cancelling', () => {
  it('takes part payments, and refunds before a cancellation frees the visit', () => {
    const { id } = issueInvoice(t.db, desk, visit, { amountPaise: 200000, method: 'upi', reference: 'UPI-1' }, NOW)
    expect(addPayment(t.db, desk, id, { amountPaise: 20000, method: 'card' }, NOW)).toMatchObject({ outstandingPaise: 500000, paymentState: 'partial' })
    expect(() => addPayment(t.db, desk, id, { amountPaise: 500001, method: 'cash' }, NOW)).toThrow(/left to pay/)
    expect(() => cancelInvoice(t.db, desk, id, 'Wrong service', NOW)).toThrow(/Refund it first/)
    expect(() => refundPayment(t.db, desk, id, { amountPaise: 220001, method: 'cash', note: 'x' }, NOW)).toThrow(/has been paid/)
    expect(() => refundPayment(t.db, desk, id, { amountPaise: 220000, method: 'cash' }, NOW)).toThrow(/Reason/)
    refundPayment(t.db, desk, id, { amountPaise: 220000, method: 'cash', note: 'Wrong service' }, NOW)
    expect(cancelInvoice(t.db, desk, id, 'Wrong service', NOW)).toMatchObject({ status: 'cancelled', paidPaise: 0 })
    // The visit can be corrected and billed again under a new number; the old invoice keeps its lines.
    updateVisitLines(t.db, desk, visit, [line(3)], NOW)
    expect(issueInvoice(t.db, desk, visit, null, NOW)).toMatchObject({ invoiceNo: 'INV13', totalPaise: 70000 })
    expect(getInvoice(t.db, id).lines).toHaveLength(3)
  })

  it('finds invoices by day, number or patient', () => {
    issueInvoice(t.db, desk, visit, null, NOW)
    expect(listInvoices(t.db, '2026-12-20', '')).toHaveLength(1)
    expect(listInvoices(t.db, '2026-12-21', '')).toHaveLength(0)
    for (const q of ['inv12', 'test pat', 'DC-000001']) expect(listInvoices(t.db, '', q)).toHaveLength(1)
    expect(listInvoices(t.db, '', '%')).toHaveLength(0)
  })
})

describe('clinic settings', () => {
  it('checks the GSTIN and logo, and fixes the first number once billing starts', () => {
    expect(() => saveClinicSettings(t.db, desk, { ...CLINIC, gstin: '123' })).toThrow(/GSTIN/)
    expect(() => saveClinicSettings(t.db, desk, { ...CLINIC, logo: 'data:image/svg+xml;base64,AAAA' })).toThrow(/PNG or JPG/)
    issueInvoice(t.db, desk, visit, null, NOW)
    expect(() => saveClinicSettings(t.db, desk, { ...CLINIC, firstInvoiceNo: 50 })).toThrow(/already started/)
    expect(getClinicSettings(t.db)).toMatchObject({ firstInvoiceNo: 12, numberingStarted: true })
  })
})
