import type { Database } from '../db/open'
import type { SessionUser } from '@shared/auth'
import type { InvoiceDetail, InvoiceLine, InvoiceSummary, Payment, PaymentMethod } from '@shared/billing'
import { AppError } from '@shared/errors'
import { financialYear, istDayBoundsUtc } from '@shared/dates'
import { docTypeFor, paymentStatus, summarizeBill, type DocType } from '@shared/gst'
import { formatRupees } from '@shared/money'
import { formatInvoiceNo, formatReceiptNo } from '@shared/numbering'
import { changeStatus } from './appointments'
import { audit, getSetting } from './audit'
import { clinicProfile } from './clinic'
import { int, obj, oneOf, optionalText, text } from './validate'

const METHODS: readonly PaymentMethod[] = ['cash', 'upi', 'card', 'other']
const MAX_PAISE = 1_000_000_000

interface InvoiceRow {
  id: number
  invoice_no: string
  appointment_id: number
  patient_id: number
  doc_type: DocType
  patient_snapshot: string
  clinic_snapshot: string
  cgst_paise: number
  sgst_paise: number
  round_off_paise: number
  total_paise: number
  status: 'issued' | 'cancelled'
  issued_at: string
  cancelled_at: string | null
  cancel_reason: string | null
  paid: number
}

const INVOICE_SELECT = `SELECT v.*, coalesce((SELECT sum(amount_paise) FROM payments WHERE invoice_id = v.id), 0) AS paid FROM invoices v`

function toSummary(r: InvoiceRow): InvoiceSummary {
  const patient = JSON.parse(r.patient_snapshot) as InvoiceDetail['patient']
  return {
    id: r.id,
    invoiceNo: r.invoice_no,
    issuedAt: r.issued_at,
    status: r.status,
    patientCode: patient.code,
    patientName: patient.name,
    totalPaise: r.total_paise,
    paidPaise: r.paid
  }
}

/** Invoices made on one IST day, or matching an invoice number, patient name or ID on any day. */
export function listInvoices(db: Database, date: unknown, query: unknown): InvoiceSummary[] {
  const q = typeof query === 'string' ? query.trim().slice(0, 100) : ''
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    return (
      db
        .prepare(
          `${INVOICE_SELECT} WHERE v.invoice_no LIKE @q ESCAPE '\\' OR json_extract(v.patient_snapshot, '$.name') LIKE @q ESCAPE '\\'
             OR json_extract(v.patient_snapshot, '$.code') LIKE @q ESCAPE '\\' ORDER BY v.seq DESC LIMIT 100`
        )
        .all({ q: like }) as InvoiceRow[]
    ).map(toSummary)
  }
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new AppError('INVALID', 'Choose a date')
  const { start, end } = istDayBoundsUtc(date)
  return (db.prepare(`${INVOICE_SELECT} WHERE v.issued_at >= ? AND v.issued_at < ? ORDER BY v.seq DESC`).all(start, end) as InvoiceRow[]).map(toSummary)
}

export function getInvoice(db: Database, invoiceId: number): InvoiceDetail {
  const r = db.prepare(`${INVOICE_SELECT} WHERE v.id = ?`).get(invoiceId) as InvoiceRow | undefined
  if (!r) throw new AppError('NOT_FOUND', 'Invoice not found')
  const lines = db
    .prepare(
      `SELECT name, sac_code AS hsn, qty, unit_price_paise AS unitPricePaise, discount_paise AS discountPaise, tax_rate_bp AS taxRateBp,
              cgst_paise AS cgstPaise, sgst_paise AS sgstPaise, total_paise AS totalPaise
         FROM invoice_lines WHERE invoice_id = ? ORDER BY line_no`
    )
    .all(invoiceId) as InvoiceLine[]
  const payments = (
    db
      .prepare('SELECT id, amount_paise AS amountPaise, method, reference, note, received_at AS receivedAt FROM payments WHERE invoice_id = ? ORDER BY id')
      .all(invoiceId) as Array<Omit<Payment, 'receiptNo'>>
  ).map((p) => ({ ...p, receiptNo: formatReceiptNo(p.id) }))
  const pay = paymentStatus(r.total_paise, payments.map((p) => p.amountPaise))
  return {
    ...toSummary(r),
    appointmentId: r.appointment_id,
    patientId: r.patient_id,
    docType: r.doc_type,
    patient: JSON.parse(r.patient_snapshot),
    clinic: JSON.parse(r.clinic_snapshot),
    logo: getSetting(db, 'clinic_logo') || null,
    lines,
    payments,
    cgstPaise: r.cgst_paise,
    sgstPaise: r.sgst_paise,
    roundOffPaise: r.round_off_paise,
    outstandingPaise: pay.outstandingPaise,
    paymentState: pay.state,
    cancelledAt: r.cancelled_at,
    cancelReason: r.cancel_reason
  }
}

/** Records money in (or, for a refund, out). Must run inside a transaction. */
function insertPayment(db: Database, user: SessionUser, invoiceId: number, input: unknown, refund: boolean, now: Date): void {
  const i = obj(input, 'payment')
  const amount = int(i.amountPaise, 'Amount in paise', 1, MAX_PAISE)
  const method = oneOf(i.method, 'payment method', METHODS)
  const reference = optionalText(i.reference, 'Reference', 60)
  const note = refund ? text(i.note, 'Reason for the refund', { max: 200 }) : null
  const invoice = getInvoice(db, invoiceId)
  if (invoice.status !== 'issued') throw new AppError('CONFLICT', 'This invoice is cancelled')
  const limit = refund ? invoice.paidPaise : invoice.outstandingPaise
  if (amount > limit) {
    throw new AppError('INVALID', refund ? `Only ${formatRupees(limit)} has been paid` : `Only ${formatRupees(limit)} is left to pay`)
  }
  const paymentId = db
    .prepare('INSERT INTO payments (invoice_id, amount_paise, method, reference, note, received_at, received_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(invoiceId, refund ? -amount : amount, method, reference, note, now.toISOString(), user.id).lastInsertRowid as number
  audit(db, {
    userId: user.id,
    action: refund ? 'payment.refund' : 'payment.receive',
    entity: 'invoice',
    entityId: invoiceId,
    after: { receiptNo: formatReceiptNo(paymentId), amountPaise: amount, method, reference },
    reason: note
  })
}

/** Makes the invoice for a visit, with the first payment if one is given. A patient who is still booked is checked in. */
export function issueInvoice(db: Database, user: SessionUser, appointmentId: number, payment: unknown, now = new Date()): InvoiceDetail {
  const id = db.transaction(() => {
    const appt = db
      .prepare(
        `SELECT a.status, a.doctor_id, p.id AS patient_id, p.patient_code AS code, p.full_name AS name, p.mobile, p.email
           FROM appointments a JOIN patients p ON p.id = a.patient_id WHERE a.id = ?`
      )
      .get(appointmentId) as { status: string; doctor_id: number; patient_id: number; code: string; name: string; mobile: string; email: string | null } | undefined
    if (!appt) throw new AppError('NOT_FOUND', 'Appointment not found')
    if (appt.status === 'cancelled' || appt.status === 'no_show') throw new AppError('CONFLICT', 'A cancelled or missed appointment can’t be billed')
    if (appt.status === 'booked') changeStatus(db, user, appointmentId, 'check_in', undefined, now)
    const items = db.prepare('SELECT * FROM appointment_items WHERE appointment_id = ? AND invoice_id IS NULL ORDER BY id').all(appointmentId) as Array<Record<string, number>>
    if (items.length === 0) throw new AppError('CONFLICT', 'This visit has already been billed')
    const clinic = clinicProfile(db, appt.doctor_id)
    if (clinic.addressLines.length === 0) throw new AppError('CONFLICT', 'The administrator needs to fill in the clinic details in Settings first')

    const bill = summarizeBill(
      items.map((l) => ({
        grossPaise: l.gross_paise,
        discountPaise: l.discount_paise,
        taxablePaise: l.taxable_paise,
        cgstPaise: l.cgst_paise,
        sgstPaise: l.sgst_paise,
        taxPaise: l.cgst_paise + l.sgst_paise,
        totalPaise: l.total_paise
      }))
    )
    const last = (db.prepare('SELECT max(seq) AS n FROM invoices').get() as { n: number | null }).n
    const seq = last === null ? Number(getSetting(db, 'first_invoice_no') ?? 1) : last + 1
    const invoiceNo = formatInvoiceNo(seq)
    const invoiceId = db
      .prepare(
        `INSERT INTO invoices (invoice_no, fy, seq, appointment_id, patient_id, doc_type, patient_snapshot, clinic_snapshot, gross_paise,
           discount_paise, taxable_paise, cgst_paise, sgst_paise, round_off_paise, total_paise, issued_at, issued_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        invoiceNo,
        financialYear(now),
        seq,
        appointmentId,
        appt.patient_id,
        docTypeFor(items.map((l) => l.tax_rate_bp)),
        JSON.stringify({ code: appt.code, name: appt.name, mobile: appt.mobile, email: appt.email }),
        JSON.stringify(clinic),
        bill.grossPaise,
        bill.discountPaise,
        bill.taxablePaise,
        bill.cgstPaise,
        bill.sgstPaise,
        bill.roundOffPaise,
        bill.totalPaise,
        now.toISOString(),
        user.id
      ).lastInsertRowid as number
    const copyLine = db.prepare(
      `INSERT INTO invoice_lines (invoice_id, line_no, name, category, purpose, sac_code, qty, unit_price_paise, gross_paise, discount_paise,
         taxable_paise, tax_rate_bp, cgst_paise, sgst_paise, total_paise)
       SELECT ?, ?, name_snapshot, category, purpose, sac_snapshot, qty, unit_price_paise, gross_paise, discount_paise,
         taxable_paise, tax_rate_bp, cgst_paise, sgst_paise, total_paise FROM appointment_items WHERE id = ?`
    )
    items.forEach((l, i) => copyLine.run(invoiceId, i + 1, l.id))
    db.prepare('UPDATE appointment_items SET invoice_id = ? WHERE appointment_id = ? AND invoice_id IS NULL').run(invoiceId, appointmentId)
    audit(db, { userId: user.id, action: 'invoice.issue', entity: 'invoice', entityId: invoiceId, after: { invoiceNo, appointmentId, totalPaise: bill.totalPaise } })
    if (payment !== null && payment !== undefined) insertPayment(db, user, invoiceId, payment, false, now)
    return invoiceId
  })()
  return getInvoice(db, id)
}

export function addPayment(db: Database, user: SessionUser, invoiceId: number, input: unknown, now = new Date()): InvoiceDetail {
  db.transaction(() => insertPayment(db, user, invoiceId, input, false, now))()
  return getInvoice(db, invoiceId)
}

export function refundPayment(db: Database, user: SessionUser, invoiceId: number, input: unknown, now = new Date()): InvoiceDetail {
  db.transaction(() => insertPayment(db, user, invoiceId, input, true, now))()
  return getInvoice(db, invoiceId)
}

/** Cancels an invoice (its number stays used) and frees the visit to be corrected and billed again. */
export function cancelInvoice(db: Database, user: SessionUser, invoiceId: number, reasonInput: unknown, now = new Date()): InvoiceDetail {
  const reason = text(reasonInput, 'Reason for cancelling', { max: 200 })
  db.transaction(() => {
    const invoice = getInvoice(db, invoiceId)
    if (invoice.status !== 'issued') throw new AppError('CONFLICT', 'This invoice is already cancelled')
    if (invoice.paidPaise !== 0) throw new AppError('CONFLICT', `${formatRupees(invoice.paidPaise)} has been paid on this invoice. Refund it first.`)
    db.prepare("UPDATE invoices SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ? WHERE id = ?").run(now.toISOString(), user.id, reason, invoiceId)
    db.prepare('UPDATE appointment_items SET invoice_id = NULL WHERE invoice_id = ?').run(invoiceId)
    audit(db, { userId: user.id, action: 'invoice.cancel', entity: 'invoice', entityId: invoiceId, before: { invoiceNo: invoice.invoiceNo, totalPaise: invoice.totalPaise }, reason })
  })()
  return getInvoice(db, invoiceId)
}
