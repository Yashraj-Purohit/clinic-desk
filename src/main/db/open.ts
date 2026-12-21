import BetterSqlite3 from 'better-sqlite3-multiple-ciphers'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { isRecoveryKey } from './keys'

export type Database = BetterSqlite3.Database

export class WrongKeyError extends Error {
  constructor() {
    super('This data file could not be opened with that key')
    this.name = 'WrongKeyError'
  }
}

/**
 * Opens (or creates) the encrypted database. SQLCipher 4 format, so a backup can also be
 * opened with standard SQLCipher tools using the recovery key as the password.
 */
export function openDatabase(file: string, key: string, options: { readonly?: boolean } = {}): Database {
  if (!isRecoveryKey(key)) throw new Error('Database key has the wrong format')
  if (!options.readonly) mkdirSync(dirname(file), { recursive: true })
  const db = new BetterSqlite3(file, { readonly: options.readonly ?? false, fileMustExist: options.readonly ?? false })
  try {
    db.pragma(`cipher = 'sqlcipher'`)
    db.pragma('legacy = 4')
    db.pragma(`key = '${key}'`) // safe: the key pattern allows only [0-9A-Z-]
    try {
      db.prepare('SELECT count(*) FROM sqlite_master').get()
    } catch {
      throw new WrongKeyError()
    }
    db.pragma('foreign_keys = ON')
    db.pragma('busy_timeout = 5000')
    if (!options.readonly) {
      db.pragma('journal_mode = WAL')
      // FULL: a power cut can never lose a committed bill.
      db.pragma('synchronous = FULL')
    }
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
