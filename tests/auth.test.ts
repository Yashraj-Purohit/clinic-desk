import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  changeOwnPassword,
  confirmRecoveryKey,
  createFirstAdmin,
  createStaff,
  LOCK_MINUTES,
  login,
  MAX_FAILED_LOGINS,
  resetPassword,
  setupStatus,
  updateStaff
} from '../src/main/services/auth'
import { Session } from '../src/main/session'
import { auditActions, makeDb, TEST_COST, type TestDb } from './helpers'
import type { SessionUser } from '@shared/auth'

let t: TestDb
let admin: SessionUser
const adminInput = { clinicName: 'Test Skin Clinic', fullName: 'Test Admin', username: 'Admin', password: 'clinic-pass-1' }

beforeEach(() => {
  t = makeDb()
})
afterEach(() => t.close())

describe('first-run setup', () => {
  it('starts needing an account and a confirmed recovery key', () => {
    expect(setupStatus(t.db)).toEqual({ needsAccount: true, recoveryKeyPending: true })
  })

  it('creates the first administrator once, then refuses', async () => {
    admin = await createFirstAdmin(t.db, adminInput, TEST_COST)
    expect(admin).toMatchObject({ username: 'admin', role: 'admin' })
    expect(setupStatus(t.db).needsAccount).toBe(false)
    await expect(createFirstAdmin(t.db, { ...adminInput, username: 'other' }, TEST_COST)).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(auditActions(t.db)).toEqual(['setup.first_admin'])
  })

  it.each([
    [{ ...adminInput, password: 'short' }, 'at least 8'],
    [{ ...adminInput, password: '1234567890' }, 'letters'],
    [{ ...adminInput, username: 'has space' }, 'User name'],
    [{ ...adminInput, clinicName: '  ' }, 'Clinic name is required']
  ])('rejects bad input %#', async (input, message) => {
    await expect(createFirstAdmin(t.db, input, TEST_COST)).rejects.toThrow(message)
  })

  it('confirms the recovery key only when typed back correctly, forgiving spaces, case and O/0', () => {
    expect(() => confirmRecoveryKey(t.db, 'ABCD', t.key)).toThrow('doesn’t match')
    expect(setupStatus(t.db).recoveryKeyPending).toBe(true)
    const sloppy = t.key.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o')
    confirmRecoveryKey(t.db, sloppy, t.key)
    expect(setupStatus(t.db).recoveryKeyPending).toBe(false)
  })
})

describe('login', () => {
  beforeEach(async () => {
    admin = await createFirstAdmin(t.db, adminInput, TEST_COST)
  })

  it('signs in with the right password, any user-name case', async () => {
    await expect(login(t.db, '  ADMIN ', 'clinic-pass-1')).resolves.toMatchObject({ id: admin.id, role: 'admin' })
    expect(auditActions(t.db)).toContain('auth.login')
  })

  it('gives the same answer for a wrong password and an unknown user', async () => {
    await expect(login(t.db, 'admin', 'wrong-pass')).rejects.toThrow('Wrong user name or password')
    await expect(login(t.db, 'nobody', 'wrong-pass')).rejects.toThrow('Wrong user name or password')
  })

  it(`locks the account for ${LOCK_MINUTES} minutes after ${MAX_FAILED_LOGINS} wrong passwords`, async () => {
    const now = new Date('2026-12-21T05:00:00Z')
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await expect(login(t.db, 'admin', 'nope', now)).rejects.toMatchObject({ code: 'INVALID' })
    await expect(login(t.db, 'admin', 'clinic-pass-1', now)).rejects.toMatchObject({ code: 'LOCKED' })
    const later = new Date(now.getTime() + (LOCK_MINUTES + 1) * 60000)
    await expect(login(t.db, 'admin', 'clinic-pass-1', later)).resolves.toMatchObject({ id: admin.id })
    expect(auditActions(t.db)).toContain('auth.locked')
  })

  it('refuses deactivated staff', async () => {
    const desk = await createStaff(t.db, admin, { fullName: 'Desk', username: 'desk', role: 'reception', password: 'desk-pass-1' }, TEST_COST)
    updateStaff(t.db, admin, desk.id, { fullName: 'Desk', role: 'reception', active: false })
    await expect(login(t.db, 'desk', 'desk-pass-1')).rejects.toThrow('Wrong user name or password')
  })
})

describe('staff accounts', () => {
  beforeEach(async () => {
    admin = await createFirstAdmin(t.db, adminInput, TEST_COST)
  })

  it('rejects a taken user name', async () => {
    await expect(createStaff(t.db, admin, { fullName: 'X', username: 'admin', role: 'reception', password: 'pass-word-1' }, TEST_COST)).rejects.toMatchObject({
      code: 'CONFLICT'
    })
  })

  it('never leaves the clinic without an active administrator', () => {
    expect(() => updateStaff(t.db, admin, admin.id, { fullName: 'Test Admin', role: 'reception', active: true })).toThrow('administrator')
    expect(() => updateStaff(t.db, admin, admin.id, { fullName: 'Test Admin', role: 'admin', active: false })).toThrow('administrator')
  })

  it('resets a password and clears a lockout', async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await login(t.db, 'admin', 'nope').catch(() => undefined)
    await resetPassword(t.db, admin, admin.id, 'brand-new-1', TEST_COST)
    await expect(login(t.db, 'admin', 'brand-new-1')).resolves.toMatchObject({ id: admin.id })
  })

  it('changes your own password only with the current one', async () => {
    await expect(changeOwnPassword(t.db, admin, 'wrong', 'another-pass-1', TEST_COST)).rejects.toThrow('current password')
    await changeOwnPassword(t.db, admin, 'clinic-pass-1', 'another-pass-1', TEST_COST)
    await expect(login(t.db, 'admin', 'another-pass-1')).resolves.toBeTruthy()
  })
})

describe('session', () => {
  const user: SessionUser = { id: 1, username: 'a', fullName: 'A', role: 'admin' }

  it('stays signed in while active and locks after the idle time', () => {
    const s = new Session(1000)
    s.signIn(user, 0)
    expect(s.current(900)).toEqual(user)
    expect(s.current(1800)).toEqual(user) // activity at 900 extended it
    expect(s.current(2801)).toBeNull()
    expect(s.current(2802)).toBeNull()
  })
})
