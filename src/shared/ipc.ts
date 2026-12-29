/**
 * Every request the screens can make, with its arguments and answer. The main process checks
 * who is signed in, and their role, before handling any of them.
 */
import type { SessionUser, SetupStatus, StaffMember } from './auth'
import type { PatientDetail, PatientInput, PatientSummary } from './patients'
import type { ClinicSettings, InvoiceDetail, InvoiceSummary, PaymentInput } from './billing'
import type { BackupFile, BackupStatus } from './backups'
import type { ClosingReport } from './reports'
import type { AppointmentDetail, BookingInput, BookingOptions, DayAppointment, DaySchedule, ServiceItem, StatusAction, VisitLineInput } from './appointments'

export interface SystemStatus {
  appVersion: string
  mode: 'development' | 'production'
  schemaVersion: number
  encrypted: boolean
  syntheticData: boolean
  clinicName: string
  today: string
  counts: {
    patients: number
    appointmentsToday: number
    completedToday: number
    activeServices: number
  }
}

export interface FirstAdminInput {
  clinicName: string
  fullName: string
  username: string
  password: string
}

export interface StaffInput {
  fullName: string
  username?: string
  role: 'admin' | 'reception'
  password?: string
  active?: boolean
}

export interface Channels {
  'system:status': { args: []; result: SystemStatus }

  'auth:setupStatus': { args: []; result: SetupStatus }
  'auth:recoveryKey': { args: []; result: string }
  'auth:confirmRecoveryKey': { args: [typed: string]; result: SetupStatus }
  'auth:createFirstAdmin': { args: [input: FirstAdminInput]; result: SessionUser }
  'auth:login': { args: [username: string, password: string]; result: SessionUser }
  'auth:logout': { args: []; result: null }
  'auth:me': { args: []; result: SessionUser | null }
  'auth:changePassword': { args: [current: string, next: string]; result: null }

  'staff:list': { args: []; result: StaffMember[] }
  'staff:create': { args: [input: StaffInput]; result: StaffMember }
  'staff:update': { args: [id: number, input: StaffInput]; result: null }
  'staff:resetPassword': { args: [id: number, password: string]; result: null }

  'patients:search': { args: [query: string]; result: PatientSummary[] }
  'patients:get': { args: [id: number]; result: PatientDetail }
  'patients:create': { args: [input: PatientInput, confirmedNotDuplicate: boolean]; result: PatientDetail }
  'patients:update': { args: [id: number, input: PatientInput]; result: PatientDetail }

  'appointments:options': { args: []; result: BookingOptions }
  'appointments:day': { args: [date: string]; result: DaySchedule }
  'appointments:week': { args: [firstDate: string]; result: DaySchedule[] }
  'appointments:get': { args: [id: number]; result: AppointmentDetail }
  'appointments:book': { args: [input: BookingInput, confirmedSameDay: boolean]; result: AppointmentDetail }
  'appointments:status': { args: [id: number, action: StatusAction, reason?: string]; result: AppointmentDetail }
  'appointments:reschedule': { args: [id: number, input: { date: string; time: string; durationMin: number; remarks?: string | null }]; result: AppointmentDetail }
  'appointments:updateLines': { args: [id: number, lines: VisitLineInput[]]; result: AppointmentDetail }
  'billing:unbilled': { args: []; result: DayAppointment[] }
  'billing:list': { args: [date: string, query: string]; result: InvoiceSummary[] }
  'billing:get': { args: [id: number]; result: InvoiceDetail }
  'billing:issue': { args: [appointmentId: number, payment: PaymentInput | null]; result: InvoiceDetail }
  'billing:pay': { args: [id: number, payment: PaymentInput]; result: InvoiceDetail }
  'billing:refund': { args: [id: number, refund: PaymentInput & { note: string }]; result: InvoiceDetail }
  'billing:cancel': { args: [id: number, reason: string]; result: InvoiceDetail }
  'reports:closing': { args: [from: string, to: string]; result: ClosingReport }
  /** Asks where to save, then writes the file. False if the person closed the dialog. */
  'reports:save': { args: [format: 'excel' | 'pdf', from: string, to: string]; result: boolean }
  'services:list': { args: []; result: ServiceItem[] }
  'services:save': { args: [id: number | null, input: Omit<ServiceItem, 'id'>]; result: ServiceItem[] }
  'settings:clinic': { args: []; result: ClinicSettings }
  'settings:saveClinic': { args: [input: Omit<ClinicSettings, 'numberingStarted'>]; result: ClinicSettings }
  'backups:status': { args: []; result: BackupStatus }
  'backups:run': { args: []; result: BackupStatus }
  /** Asks for the USB drive. Unchanged if the person closed the dialog. */
  'backups:chooseFolder': { args: []; result: BackupStatus }
  'backups:list': { args: []; result: BackupFile[] }
  'backups:pick': { args: []; result: BackupFile | null }
  /** On success the app closes and opens again. */
  'backups:restore': { args: [id: string, recoveryKey: string | null]; result: null }
}

export type Channel = keyof Channels

export const CHANNELS: readonly Channel[] = [
  'system:status',
  'auth:setupStatus',
  'auth:recoveryKey',
  'auth:confirmRecoveryKey',
  'auth:createFirstAdmin',
  'auth:login',
  'auth:logout',
  'auth:me',
  'auth:changePassword',
  'staff:list',
  'staff:create',
  'staff:update',
  'staff:resetPassword',
  'patients:search',
  'patients:get',
  'patients:create',
  'patients:update',
  'appointments:options',
  'appointments:day',
  'appointments:week',
  'appointments:get',
  'appointments:book',
  'appointments:status',
  'appointments:reschedule',
  'appointments:updateLines',
  'billing:unbilled',
  'billing:list',
  'billing:get',
  'billing:issue',
  'billing:pay',
  'billing:refund',
  'billing:cancel',
  'reports:closing',
  'reports:save',
  'services:list',
  'services:save',
  'settings:clinic',
  'settings:saveClinic',
  'backups:status',
  'backups:run',
  'backups:chooseFolder',
  'backups:list',
  'backups:pick',
  'backups:restore'
]

/** What the preload script exposes as `window.clinic`. */
export interface ClinicBridge {
  invoke(channel: Channel, ...args: unknown[]): Promise<import('./errors').IpcResult<unknown>>
}
