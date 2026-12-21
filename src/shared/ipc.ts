/**
 * The only door between the screens and the data. Every call here is handled in the
 * main process, which checks who is asking before touching the database.
 */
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

export interface ClinicApi {
  system: {
    status(): Promise<SystemStatus>
  }
}

export const IPC = {
  systemStatus: 'system:status'
} as const
