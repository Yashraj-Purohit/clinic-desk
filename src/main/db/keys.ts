import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * The database is encrypted with a "recovery key": 32 characters of Crockford base32
 * (160 random bits), shown as 8 groups of 4, e.g. "7KQ2-M9XD-...".
 * - On the clinic PC, Windows keeps the key (Electron safeStorage / DPAPI), so nobody types it.
 * - A printed copy is the only way to open a backup on another PC. Lose it and the data is gone.
 * The key is used as the SQLCipher passphrase, so standard SQLCipher tools can open a backup too.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford: no I, L, O, U
const KEY_CHARS = 32
const KEY_PATTERN = /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/

export class RecoveryKeyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RecoveryKeyError'
  }
}

function group(chars: string): string {
  return chars.match(/.{4}/g)!.join('-')
}

export function generateRecoveryKey(): string {
  const bytes = randomBytes(20) // 160 bits → exactly 32 base32 characters
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  return group(out)
}

/** Accepts what a person types: any case, spaces or dashes anywhere, and O/I/L mistaken for 0/1/1. */
export function normalizeRecoveryKey(input: string): string {
  const cleaned = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  if (cleaned.length !== KEY_CHARS || [...cleaned].some((c) => !ALPHABET.includes(c))) {
    throw new RecoveryKeyError('That recovery key is not complete. It has 8 groups of 4 letters and numbers.')
  }
  return group(cleaned)
}

export function isRecoveryKey(value: string): boolean {
  return KEY_PATTERN.test(value)
}

/** The part of Electron's safeStorage we use; injected so tests can run without Electron. */
export interface SecretProtector {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

export function saveProtectedKey(file: string, key: string, protector: SecretProtector): void {
  if (!isRecoveryKey(key)) throw new RecoveryKeyError('Refusing to save a malformed key')
  if (!protector.isEncryptionAvailable()) {
    throw new RecoveryKeyError('Windows secure storage is not available, so the database key cannot be stored safely')
  }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, protector.encryptString(key), { mode: 0o600 })
}

export function loadProtectedKey(file: string, protector: SecretProtector): string | null {
  if (!existsSync(file)) return null
  const key = protector.decryptString(readFileSync(file))
  if (!isRecoveryKey(key)) throw new RecoveryKeyError('The stored database key is damaged')
  return key
}
