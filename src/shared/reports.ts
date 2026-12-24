import type { AppointmentStatus, DayAppointment } from './appointments'
import type { PaymentMethod } from './billing'

/** One visit that is completed, or billed and still in the clinic. Before billing the total is the visit's own; after, the invoice's (rounded to the rupee). */
export interface ClosingRow extends DayAppointment {
  invoiceId: number | null
  invoiceNo: string | null
  /** Paid on the invoice up to now, less refunds, whichever day it came in. */
  receivedPaise: number
  /** 0 until the visit is billed. */
  outstandingPaise: number
  methods: PaymentMethod[]
}

export interface ClosingReport {
  clinicName: string
  from: string
  to: string
  madeAt: string
  counts: Record<AppointmentStatus, number>
  rows: ClosingRow[]
  totals: {
    patients: number
    consultations: number
    procedures: number
    basePaise: number
    discountPaise: number
    afterDiscountPaise: number
    taxPaise: number
    roundOffPaise: number
    totalPaise: number
    billedPaise: number
    unbilledVisits: number
    unbilledPaise: number
    receivedPaise: number
    outstandingPaise: number
  }
  /** Money that changed hands on these dates, for any visit: this is what the cash drawer should match. */
  money: Array<{ method: PaymentMethod; inPaise: number; refundPaise: number; netPaise: number }>
  moneyNetPaise: number
  /** The part of moneyNetPaise that belongs to visits outside these dates. */
  moneyOtherVisitsPaise: number
}
