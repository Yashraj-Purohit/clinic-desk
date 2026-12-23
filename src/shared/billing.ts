import type { DocType, PaymentState } from './gst'

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'other'

export const METHOD_LABEL: Record<PaymentMethod, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', other: 'Other' }

/** The letterhead. Editable by the administrator; each invoice keeps a copy from the day it was made. */
export interface ClinicProfile {
  clinicName: string
  addressLines: string[]
  gstin: string | null
  doctorName: string
  qualifications: string | null
  registrationNo: string | null
  doctorPhone: string | null
}

export interface ClinicSettings extends ClinicProfile {
  /** PNG or JPEG data URL. */
  logo: string | null
  /** Number for the very first invoice, to carry on from the clinic's old series. */
  firstInvoiceNo: number
  /** True once an invoice exists: the first number can no longer change. */
  numberingStarted: boolean
}

export interface PaymentInput {
  amountPaise: number
  method: PaymentMethod
  reference?: string | null
}

export interface Payment {
  id: number
  receiptNo: string
  /** Negative for a refund. */
  amountPaise: number
  method: PaymentMethod
  reference: string | null
  note: string | null
  receivedAt: string
}

export interface InvoiceSummary {
  id: number
  invoiceNo: string
  issuedAt: string
  status: 'issued' | 'cancelled'
  patientCode: string
  patientName: string
  totalPaise: number
  paidPaise: number
}

export interface InvoiceLine {
  name: string
  hsn: string | null
  qty: number
  unitPricePaise: number
  discountPaise: number
  taxRateBp: number
  cgstPaise: number
  sgstPaise: number
  totalPaise: number
}

export interface InvoiceDetail extends InvoiceSummary {
  appointmentId: number
  patientId: number
  docType: DocType
  patient: { code: string; name: string; mobile: string; email: string | null }
  clinic: ClinicProfile
  logo: string | null
  lines: InvoiceLine[]
  payments: Payment[]
  cgstPaise: number
  sgstPaise: number
  roundOffPaise: number
  outstandingPaise: number
  paymentState: PaymentState
  cancelledAt: string | null
  cancelReason: string | null
}
