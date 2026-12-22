/**
 * Invoice numbers as on the clinic's current invoices: "INV12". One series that never restarts,
 * so a number stays unique in every financial year. At most 16 characters (Rule 46, CGST Rules).
 */
export function formatInvoiceNo(seq: number): string {
  if (!Number.isInteger(seq) || seq < 1 || seq > 999_999_999) throw new Error('Invoice sequence must start at 1')
  return `INV${seq}`
}

/** Receipt numbers: one per payment or refund. Payments are never deleted, so ids run in sequence. */
export function formatReceiptNo(paymentId: number): string {
  return `RCPT${paymentId}`
}

/** Patient IDs: "DC-000123". */
export function formatPatientCode(prefix: string, seq: number): string {
  if (!Number.isInteger(seq) || seq < 1) throw new Error('Patient sequence must start at 1')
  return `${prefix}-${String(seq).padStart(6, '0')}`
}

/** Appointment references: "A-261221-007" (IST date + sequence for that day). */
export function formatAppointmentRef(istIsoDate: string, seqOfDay: number): string {
  const [y, m, d] = istIsoDate.split('-')
  return `A-${y.slice(2)}${m}${d}-${String(seqOfDay).padStart(3, '0')}`
}
