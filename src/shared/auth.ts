export type Role = 'admin' | 'reception'

export interface SessionUser {
  id: number
  username: string
  fullName: string
  role: Role
}

export interface SetupStatus {
  /** No login exists yet: create the first administrator. */
  needsAccount: boolean
  /** The recovery key has not been written down and confirmed yet. */
  recoveryKeyPending: boolean
  /** Set when the clinic's data can't be opened: why. Only restoring is possible. */
  cannotOpen?: string
}

export interface StaffMember {
  id: number
  username: string
  fullName: string
  role: Role
  active: boolean
  lastLoginAt: string | null
}
