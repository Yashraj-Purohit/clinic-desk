import type { Gender } from './patients'

export type AppointmentStatus = 'booked' | 'checked_in' | 'completed' | 'cancelled' | 'no_show'

/** One row on the Today board. */
export interface DayAppointment {
  id: number
  refNo: string
  startsAt: string
  durationMin: number
  status: AppointmentStatus
  remarks: string | null
  patient: {
    id: number
    patientCode: string
    fullName: string
    gender: Gender
    age: number | null
    mobile: string
  }
  services: string
  /** Without GST, as the invoice prints it. Base price = taxablePaise + discountExTaxPaise. */
  discountExTaxPaise: number
  taxablePaise: number
  taxPaise: number
  totalPaise: number
  /** Has an invoice that isn't cancelled. */
  billed: boolean
}

export interface DaySchedule {
  date: string
  appointments: DayAppointment[]
  counts: Record<AppointmentStatus, number>
}

/** A body area with its own price, e.g. for laser hair reduction. */
export interface ServiceArea {
  name: string
  pricePaise: number
  /** Priced per piece: what the desk counts, e.g. "warts". The count is the line's quantity. */
  unit?: string
  /** Only when they differ from the service's own, e.g. a peel for acne is exempt. */
  hsn?: string
  taxRateBp?: number
}

export interface ServiceOption {
  id: number
  category: 'consultation' | 'procedure'
  name: string
  pricePaise: number
  taxRateBp: number
  isOther: boolean
  hsn: string | null
  /** Priced per piece: what the desk counts, e.g. "lesions". */
  unit: string | null
  /** Empty when the service has one price. */
  areas: ServiceArea[]
}

export interface DoctorOption {
  id: number
  fullName: string
}

export interface ClinicHours {
  /** "10:00" */
  start: string
  /** "20:00" */
  end: string
  slotMin: number
}

/** What the desk is allowed to do with prices: set by the administrator. */
export interface BillingRules {
  /** Basis points: 1000 = 10%. Null = no limit (administrators). */
  maxDiscountBp: number | null
  otherAllowed: boolean
}

export interface BookingOptions {
  services: ServiceOption[]
  doctors: DoctorOption[]
  hours: ClinicHours
  rules: BillingRules
}

/** A service as the administrator edits it. */
export interface ServiceItem {
  id: number
  category: 'consultation' | 'procedure'
  name: string
  /** HSN or SAC number, printed on the invoice. */
  hsn: string | null
  pricePaise: number
  taxRateBp: number
  active: boolean
  /** Priced per piece: what the desk counts, e.g. "lesions". */
  unit?: string | null
  /** When filled, these prices are used and `pricePaise` is the lowest of them. */
  areas: ServiceArea[]
}

/** One service on a visit, as the form sends it. */
export interface VisitLineInput {
  serviceId: number
  qty: number
  discount: { type: 'pct'; bp: number } | { type: 'flat'; paise: number } | null
  /** Name of the area, for a service priced by area. */
  area?: string | null
  /** Only for "Other": everything is typed in. */
  name?: string
  pricePaise?: number
  hsn?: string | null
  taxRateBp?: number
}

export interface BookingInput {
  patientId: number
  doctorId: number
  /** IST date "2026-12-22" and time "10:30". */
  date: string
  time: string
  durationMin: number
  remarks: string | null
  lines: VisitLineInput[]
}

export interface VisitLine {
  id: number
  serviceId: number | null
  /** Includes the area, if there is one. */
  name: string
  area: string | null
  hsn: string | null
  category: 'consultation' | 'procedure'
  qty: number
  unitPricePaise: number
  discountType: 'pct' | 'flat' | null
  discountValue: number | null
  discountPaise: number
  taxablePaise: number
  taxRateBp: number
  taxPaise: number
  totalPaise: number
  billed: boolean
}

export interface AppointmentDetail extends DayAppointment {
  doctor: DoctorOption
  checkedInAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
  lines: VisitLine[]
  /** The current (not cancelled) invoice, once billed. */
  invoiceId: number | null
}

export type StatusAction = 'check_in' | 'complete' | 'no_show' | 'cancel' | 'undo'

/** Which buttons make sense for an appointment in this state. */
export function allowedActions(status: AppointmentStatus): StatusAction[] {
  switch (status) {
    case 'booked':
      return ['check_in', 'complete', 'no_show', 'cancel']
    case 'checked_in':
      return ['complete', 'cancel', 'undo']
    case 'completed':
    case 'no_show':
      return ['undo']
    case 'cancelled':
      return []
  }
}
