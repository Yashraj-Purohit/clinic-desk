import type { Database } from '../db/open'
import { DEFAULT_COST, hashSecret, validateNewPassword, verifySecret, type HashCost } from '../auth/password'
import { normalizeRecoveryKey } from '../db/keys'
import { AppError } from '@shared/errors'
import type { Role, SessionUser, SetupStatus, StaffMember } from '@shared/auth'
import { audit, getSetting, setSetting } from './audit'
import { obj, oneOf, text } from './validate'

export const MAX_FAILED_LOGINS = 5
export const LOCK_MINUTES = 15
const ROLES = ['admin', 'reception'] as const

interface UserRow {
  id: number
  username: string
  full_name: string
  password_hash: string
  role: Role
  active: number
  failed_logins: number
  locked_until: string | null
}

const toSessionUser = (u: UserRow): SessionUser => ({ id: u.id, username: u.username, fullName: u.full_name, role: u.role })

// Checked against when the user name doesn't exist, so a wrong name takes as long as a wrong password.
let dummyHash: Promise<string> | null = null

function validateUsername(value: unknown): string {
  const username = text(value, 'User name', { max: 32 }).toLowerCase()
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new AppError('INVALID', 'User name: 3–32 letters or numbers, no spaces')
  }
  return username
}

function newPassword(value: unknown): string {
  if (typeof value !== 'string') throw new AppError('INVALID', 'Enter a password')
  if (value.length > 128) throw new AppError('INVALID', 'The password is too long')
  const problem = validateNewPassword(value)
  if (problem) throw new AppError('INVALID', problem)
  return value
}

export function setupStatus(db: Database): SetupStatus {
  const users = (db.prepare('SELECT count(*) n FROM users').get() as { n: number }).n
  return {
    needsAccount: users === 0,
    recoveryKeyPending: getSetting(db, 'recovery_key_confirmed') !== 'true'
  }
}

/** First run only: the clinic's name and the first administrator. */
export async function createFirstAdmin(db: Database, input: unknown, cost: HashCost = DEFAULT_COST): Promise<SessionUser> {
  const i = obj(input)
  const clinicName = text(i.clinicName, 'Clinic name', { max: 100 })
  const fullName = text(i.fullName, 'Your name', { max: 100 })
  const username = validateUsername(i.username)
  const hash = await hashSecret(newPassword(i.password), cost)

  return db.transaction(() => {
    if (!setupStatus(db).needsAccount) throw new AppError('CONFLICT', 'The clinic is already set up. Please sign in.')
    setSetting(db, 'clinic_name', clinicName)
    const id = db
      .prepare("INSERT INTO users (username, full_name, password_hash, role) VALUES (?, ?, ?, 'admin')")
      .run(username, fullName, hash).lastInsertRowid as number
    audit(db, { userId: id, action: 'setup.first_admin', entity: 'user', entityId: id, after: { username, fullName, clinicName } })
    return { id, username, fullName, role: 'admin' as const }
  })()
}

/** The person proves they wrote the key down by typing it back. */
export function confirmRecoveryKey(db: Database, typed: unknown, actualKey: string): void {
  let matches = false
  try {
    matches = typeof typed === 'string' && normalizeRecoveryKey(typed) === normalizeRecoveryKey(actualKey)
  } catch {
    matches = false
  }
  if (!matches) throw new AppError('INVALID', 'That doesn’t match the recovery key. Check each group of 4 and try again.')
  setSetting(db, 'recovery_key_confirmed', 'true')
  audit(db, { userId: null, action: 'setup.recovery_key_confirmed', entity: 'settings' })
}

export async function login(db: Database, usernameInput: unknown, password: unknown, now = new Date()): Promise<SessionUser> {
  const wrong = new AppError('INVALID', 'Wrong user name or password')
  if (typeof usernameInput !== 'string' || typeof password !== 'string' || password.length > 128) throw wrong
  const username = usernameInput.trim().toLowerCase()
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined

  if (!user || !user.active) {
    dummyHash ??= hashSecret('not-a-real-password')
    await verifySecret(password, await dummyHash)
    if (user) audit(db, { userId: user.id, action: 'auth.login_failed', entity: 'user', entityId: user.id, reason: 'inactive' })
    throw wrong
  }

  if (user.locked_until && user.locked_until > now.toISOString()) {
    const until = new Date(user.locked_until).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
    throw new AppError('LOCKED', `Too many wrong passwords. Try again after ${until}, or ask the administrator.`)
  }

  if (!(await verifySecret(password, user.password_hash))) {
    const failed = user.failed_logins + 1
    if (failed >= MAX_FAILED_LOGINS) {
      const until = new Date(now.getTime() + LOCK_MINUTES * 60000).toISOString()
      db.prepare('UPDATE users SET failed_logins = 0, locked_until = ? WHERE id = ?').run(until, user.id)
      audit(db, { userId: user.id, action: 'auth.locked', entity: 'user', entityId: user.id, reason: `${failed} wrong passwords` })
    } else {
      db.prepare('UPDATE users SET failed_logins = ? WHERE id = ?').run(failed, user.id)
      audit(db, { userId: user.id, action: 'auth.login_failed', entity: 'user', entityId: user.id })
    }
    throw wrong
  }

  db.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?').run(now.toISOString(), user.id)
  audit(db, { userId: user.id, action: 'auth.login', entity: 'user', entityId: user.id })
  return toSessionUser(user)
}

// Staff accounts (administrator only) ---------------------------------------------------------

export function listStaff(db: Database): StaffMember[] {
  return (
    db.prepare('SELECT id, username, full_name, role, active, last_login_at FROM users ORDER BY active DESC, full_name').all() as Array<
      Pick<UserRow, 'id' | 'username' | 'full_name' | 'role' | 'active'> & { last_login_at: string | null }
    >
  ).map((u) => ({ id: u.id, username: u.username, fullName: u.full_name, role: u.role, active: u.active === 1, lastLoginAt: u.last_login_at }))
}

export async function createStaff(db: Database, actor: SessionUser, input: unknown, cost: HashCost = DEFAULT_COST): Promise<StaffMember> {
  const i = obj(input)
  const fullName = text(i.fullName, 'Name', { max: 100 })
  const username = validateUsername(i.username)
  const role = oneOf(i.role, 'Role', ROLES)
  const hash = await hashSecret(newPassword(i.password), cost)
  return db.transaction(() => {
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
      throw new AppError('CONFLICT', `The user name “${username}” is taken`)
    }
    const id = db
      .prepare('INSERT INTO users (username, full_name, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(username, fullName, hash, role).lastInsertRowid as number
    audit(db, { userId: actor.id, action: 'staff.create', entity: 'user', entityId: id, after: { username, fullName, role } })
    return { id, username, fullName, role, active: true, lastLoginAt: null }
  })()
}

function activeAdmins(db: Database): number {
  return (db.prepare("SELECT count(*) n FROM users WHERE role = 'admin' AND active = 1").get() as { n: number }).n
}

export function updateStaff(db: Database, actor: SessionUser, userId: number, input: unknown): void {
  const i = obj(input)
  const fullName = text(i.fullName, 'Name', { max: 100 })
  const role = oneOf(i.role, 'Role', ROLES)
  const active = i.active === true
  db.transaction(() => {
    const before = db.prepare('SELECT full_name, role, active FROM users WHERE id = ?').get(userId) as
      | { full_name: string; role: Role; active: number }
      | undefined
    if (!before) throw new AppError('NOT_FOUND', 'No such staff member')
    db.prepare('UPDATE users SET full_name = ?, role = ?, active = ? WHERE id = ?').run(fullName, role, active ? 1 : 0, userId)
    if (activeAdmins(db) === 0) throw new AppError('CONFLICT', 'At least one active administrator must remain')
    audit(db, {
      userId: actor.id,
      action: 'staff.update',
      entity: 'user',
      entityId: userId,
      before: { fullName: before.full_name, role: before.role, active: before.active === 1 },
      after: { fullName, role, active }
    })
  })()
}

export async function resetPassword(db: Database, actor: SessionUser, userId: number, password: unknown, cost: HashCost = DEFAULT_COST): Promise<void> {
  const hash = await hashSecret(newPassword(password), cost)
  const changes = db
    .prepare('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?')
    .run(hash, userId).changes
  if (changes === 0) throw new AppError('NOT_FOUND', 'No such staff member')
  audit(db, { userId: actor.id, action: 'staff.reset_password', entity: 'user', entityId: userId })
}

export async function changeOwnPassword(db: Database, actor: SessionUser, current: unknown, next: unknown, cost: HashCost = DEFAULT_COST): Promise<void> {
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(actor.id) as { password_hash: string } | undefined
  if (!row || typeof current !== 'string' || !(await verifySecret(current, row.password_hash))) {
    throw new AppError('INVALID', 'Your current password is wrong')
  }
  const hash = await hashSecret(newPassword(next), cost)
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, actor.id)
  audit(db, { userId: actor.id, action: 'auth.change_password', entity: 'user', entityId: actor.id })
}
