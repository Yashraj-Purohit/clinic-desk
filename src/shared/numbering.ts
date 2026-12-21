/**
 * Document numbers. The invoice format is provisional until the clinic confirms it.
 * GST invoices need a unique, consecutive serial for each financial year, at most
 * 16 characters, using letters, digits, "-" and "/" (Rule 46, CGST Rules — to be confirmed by the CA).
 */
export const MAX_INVOICE_NO_LENGTH = 16

export function formatInvoiceNo(prefix: string, fy: string, seq: number): string {
  if (!Number.isInteger(seq) || seq < 1) throw new Error('Invoice sequence must start at 1')
  const invoiceNo = `${prefix}/${fy}/${String(seq).padStart(5, '0')}`
  if (invoiceNo.length > MAX_INVOICE_NO_LENGTH) {
    throw new Error(`Invoice number ${invoiceNo} is longer than ${MAX_INVOICE_NO_LENGTH} characters`)
  }
  if (!/^[A-Za-z0-9/-]+$/.test(invoiceNo)) {
    throw new Error(`Invoice number ${invoiceNo} may only use letters, digits, "-" and "/"`)
  }
  return invoiceNo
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
