import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  generateRecoveryKey,
  isRecoveryKey,
  loadProtectedKey,
  normalizeRecoveryKey,
  RecoveryKeyError,
  saveProtectedKey,
  type SecretProtector
} from '../src/main/db/keys'
import { hashSecret, validateNewPassword, validatePin, verifySecret } from '../src/main/auth/password'

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

/** Stand-in for Windows secure storage: reversible but not plain text. */
const fakeProtector: SecretProtector = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(text, 'utf8').map((b) => b ^ 0x5a) as Buffer,
  decryptString: (buf) => Buffer.from(buf.map((b) => b ^ 0x5a)).toString('utf8')
}

describe('recovery keys', () => {
  it('are 8 groups of 4 and unique', () => {
    const keys = new Set(Array.from({ length: 200 }, generateRecoveryKey))
    expect(keys.size).toBe(200)
    for (const key of keys) expect(isRecoveryKey(key)).toBe(true)
  })

  it('accept sloppy typing', () => {
    const key = generateRecoveryKey()
    expect(normalizeRecoveryKey(key.toLowerCase().replace(/-/g, ' '))).toBe(key)
    expect(normalizeRecoveryKey('oooo-iiii-llll-0000-1111-2222-3333-4444')).toBe('0000-1111-1111-0000-1111-2222-3333-4444')
  })

  it('reject incomplete keys', () => {
    expect(() => normalizeRecoveryKey('ABCD-EFGH')).toThrow(RecoveryKeyError)
    expect(() => normalizeRecoveryKey('UUUU-UUUU-UUUU-UUUU-UUUU-UUUU-UUUU-UUUU')).toThrow(RecoveryKeyError)
  })

  it('are stored protected and read back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clinic-key-'))
    dirs.push(dir)
    const file = join(dir, 'nested', 'key.bin')
    const key = generateRecoveryKey()
    expect(loadProtectedKey(file, fakeProtector)).toBeNull()
    saveProtectedKey(file, key, fakeProtector)
    expect(readFileSync(file).toString('utf8')).not.toContain(key)
    expect(loadProtectedKey(file, fakeProtector)).toBe(key)
  })

  it('refuse to store a key when secure storage is unavailable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clinic-key-'))
    dirs.push(dir)
    expect(() => saveProtectedKey(join(dir, 'k'), generateRecoveryKey(), { ...fakeProtector, isEncryptionAvailable: () => false })).toThrow(
      /secure storage/
    )
  })
})

describe('passwords', () => {
  const cheap = { memoryKiB: 1024, iterations: 1 }

  it('hash with argon2id and verify', async () => {
    const hash = await hashSecret('clinic-pass-1', cheap)
    expect(hash).toMatch(/^\$argon2id\$/)
    expect(await verifySecret('clinic-pass-1', hash)).toBe(true)
    expect(await verifySecret('clinic-pass-2', hash)).toBe(false)
    expect(await verifySecret('x', 'not-a-hash')).toBe(false)
  })

  it('salt every hash', async () => {
    expect(await hashSecret('same', cheap)).not.toBe(await hashSecret('same', cheap))
  })

  it('use the default cost in about a second or less', async () => {
    const started = Date.now()
    await hashSecret('clinic-pass-1')
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('validate new passwords and PINs', () => {
    expect(validateNewPassword('short')).toMatch(/8 characters/)
    expect(validateNewPassword('12345678')).toMatch(/letters/)
    expect(validateNewPassword('reception2026')).toBeNull()
    expect(validatePin('1234')).toBeNull()
    expect(validatePin('12a4')).not.toBeNull()
  })
})
