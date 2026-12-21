/**
 * Every request the screens can make, with its arguments and answer. The main process checks
 * who is signed in, and their role, before handling any of them.
 */
import type { SessionUser, SetupStatus, StaffMember } from './auth'
import type { PatientDetail, PatientInput, PatientSummary } from './patients'
import type { DaySchedule } from './appointments'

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

  'appointments:day': { args: [date: string]; result: DaySchedule }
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
  'appointments:day'
]

/** What the preload script exposes as `window.clinic`. */
export interface ClinicBridge {
  invoke(channel: Channel, ...args: unknown[]): Promise<import('./errors').IpcResult<unknown>>
}
