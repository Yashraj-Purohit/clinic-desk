import type { Database } from '../db/open'
import { METHOD_LABEL, type PaymentMethod } from '@shared/billing'
import { addDays, istDate, istDayBoundsUtc, istTime } from '@shared/dates'
import { AppError } from '@shared/errors'
import type { ClosingReport, ClosingRow } from '@shared/reports'
import { appointmentsBetween } from './appointments'
import { getSetting } from './audit'

const MAX_DAYS = 92

function reportDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw new AppError('INVALID', 'Choose a date')
  return value
}

/** Visits completed (or already billed) on these IST dates, what was billed for them, and the money that came in on these dates. */
export function closingReport(db: Database, fromInput: unknown, toInput: unknown, now = new Date()): ClosingReport {
  const from = reportDate(fromInput)
  const to = reportDate(toInput)
  if (to < from) throw new AppError('INVALID', 'The last date is before the first')
  if (to >= addDays(from, MAX_DAYS)) throw new AppError('INVALID', `Choose up to ${MAX_DAYS} days at a time`)
  const { start } = istDayBoundsUtc(from)
  const { end } = istDayBoundsUtc(to)

  const { appointments, counts } = appointmentsBetween(db, start, end, now)
  const invoiceOf = db.prepare("SELECT id, invoice_no, total_paise, round_off_paise FROM invoices WHERE appointment_id = ? AND status = 'issued'")
  const paidOn = db.prepare('SELECT method, sum(amount_paise) AS net FROM payments WHERE invoice_id = ? GROUP BY method ORDER BY min(id)')
  let roundOffPaise = 0
  const rows = appointments
    .filter((a) => a.status === 'completed' || a.billed)
    .map((a): ClosingRow => {
      const invoice = invoiceOf.get(a.id) as { id: number; invoice_no: string; total_paise: number; round_off_paise: number } | undefined
      if (!invoice) return { ...a, invoiceId: null, invoiceNo: null, receivedPaise: 0, outstandingPaise: 0, methods: [] }
      roundOffPaise += invoice.round_off_paise
      const paid = paidOn.all(invoice.id) as Array<{ method: PaymentMethod; net: number }>
      const receivedPaise = paid.reduce((n, p) => n + p.net, 0)
      return {
        ...a,
        totalPaise: invoice.total_paise,
        invoiceId: invoice.id,
        invoiceNo: invoice.invoice_no,
        receivedPaise,
        outstandingPaise: invoice.total_paise - receivedPaise,
        methods: paid.filter((p) => p.net > 0).map((p) => p.method)
      }
    })

  const done = db
    .prepare(
      `SELECT coalesce(sum(CASE i.category WHEN 'consultation' THEN i.qty END), 0) AS consultations, coalesce(sum(CASE i.category WHEN 'procedure' THEN i.qty END), 0) AS procedures
         FROM appointment_items i JOIN appointments a ON a.id = i.appointment_id WHERE (a.status = 'completed' OR i.invoice_id IS NOT NULL) AND a.starts_at >= ? AND a.starts_at < ?`
    )
    .get(start, end) as { consultations: number; procedures: number }
  const received = db
    .prepare(
      `SELECT method, sum(max(amount_paise, 0)) AS inPaise, -sum(min(amount_paise, 0)) AS refundPaise, sum(amount_paise) AS netPaise
         FROM payments WHERE received_at >= ? AND received_at < ? GROUP BY method`
    )
    .all(start, end) as ClosingReport['money']
  const other = db
    .prepare(
      `SELECT coalesce(sum(p.amount_paise), 0) AS n FROM payments p JOIN invoices v ON v.id = p.invoice_id JOIN appointments a ON a.id = v.appointment_id
        WHERE p.received_at >= @start AND p.received_at < @end AND NOT (a.starts_at >= @start AND a.starts_at < @end)`
    )
    .get({ start, end }) as { n: number }

  const sum = (list: ClosingRow[], pick: (r: ClosingRow) => number) => list.reduce((n, r) => n + pick(r), 0)
  const unbilled = rows.filter((r) => r.invoiceId === null)
  const totalPaise = sum(rows, (r) => r.totalPaise)
  const unbilledPaise = sum(unbilled, (r) => r.totalPaise)
  return {
    clinicName: getSetting(db, 'clinic_name') ?? 'Clinic',
    from,
    to,
    madeAt: now.toISOString(),
    counts,
    rows,
    totals: {
      patients: new Set(rows.map((r) => r.patient.id)).size,
      ...done,
      basePaise: sum(rows, (r) => r.taxablePaise + r.discountExTaxPaise),
      discountPaise: sum(rows, (r) => r.discountExTaxPaise),
      afterDiscountPaise: sum(rows, (r) => r.taxablePaise),
      taxPaise: sum(rows, (r) => r.taxPaise),
      roundOffPaise,
      totalPaise,
      billedPaise: totalPaise - unbilledPaise,
      unbilledVisits: unbilled.length,
      unbilledPaise,
      receivedPaise: sum(rows, (r) => r.receivedPaise),
      outstandingPaise: sum(rows, (r) => r.outstandingPaise)
    },
    money: (Object.keys(METHOD_LABEL) as PaymentMethod[]).map((method) => received.find((m) => m.method === method) ?? { method, inPaise: 0, refundPaise: 0, netPaise: 0 }),
    moneyNetPaise: received.reduce((n, m) => n + m.netPaise, 0),
    moneyOtherVisitsPaise: other.n
  }
}

/** The report as a spreadsheet. shortcut: CSV, which Excel opens directly; use an .xlsx library if formatting is wanted. */
export function closingCsv(r: ClosingReport): string {
  const rs = (paise: number) => (paise / 100).toFixed(2)
  // A name starting with = + - @ would run as a formula in Excel, so it gets a leading apostrophe.
  const cell = (v: string | number) => `"${String(v).replace(/^(?=[=+@\t\r]|-(?!\d+(\.\d+)?$))/, "'").replace(/"/g, '""')}"`
  const t = r.totals
  const lines: Array<Array<string | number>> = [
    [r.clinicName],
    ['Daily closing report', r.from, r.to],
    [],
    ['S. No.', 'Date', 'Time', 'Patient ID', 'Patient', 'Services', 'Base price', 'Discount', 'After discount', 'GST', 'Total', 'Received', 'Outstanding', 'Payment', 'Invoice'],
    ...r.rows.map((v, i) => [
      i + 1,
      istDate(new Date(v.startsAt)),
      istTime(new Date(v.startsAt)),
      v.patient.patientCode,
      v.patient.fullName,
      v.services,
      rs(v.taxablePaise + v.discountExTaxPaise),
      rs(v.discountExTaxPaise),
      rs(v.taxablePaise),
      rs(v.taxPaise),
      rs(v.totalPaise),
      rs(v.receivedPaise),
      rs(v.outstandingPaise),
      v.methods.map((m) => METHOD_LABEL[m]).join(', '),
      v.invoiceNo ?? 'Not billed'
    ]),
    ['', '', '', '', '', 'Total', rs(t.basePaise), rs(t.discountPaise), rs(t.afterDiscountPaise), rs(t.taxPaise), rs(t.totalPaise), rs(t.receivedPaise), rs(t.outstandingPaise)],
    [],
    ['Patients visited', t.patients],
    ['Consultations', t.consultations],
    ['Procedures', t.procedures],
    ['Round off', rs(t.roundOffPaise)],
    ['Billed', rs(t.billedPaise)],
    [`Not billed yet (${t.unbilledVisits} visits)`, rs(t.unbilledPaise)],
    [],
    ['Money received on these dates', 'Received', 'Refunded', 'Net'],
    ...r.money.map((m) => [METHOD_LABEL[m.method], rs(m.inPaise), rs(m.refundPaise), rs(m.netPaise)]),
    ['Total', '', '', rs(r.moneyNetPaise)],
    ['Part of this for visits on other dates', '', '', rs(r.moneyOtherVisitsPaise)]
  ]
  // The leading mark tells Excel the file is UTF-8.
  return '\uFEFF' + lines.map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n'
}
