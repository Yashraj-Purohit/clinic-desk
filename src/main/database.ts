import { app, safeStorage } from 'electron'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openDatabase, type Database } from './db/open'
import { migrate } from './db/migrate'
import { generateRecoveryKey, loadProtectedKey, saveProtectedKey } from './db/keys'
import { DEV_DB_KEY, DEV_DB_RELATIVE_PATH } from './dev'

export class MissingKeyError extends Error {
  constructor() {
    super('The clinic data is here, but this PC no longer holds its key. Restore it with the printed recovery key.')
    this.name = 'MissingKeyError'
  }
}

export interface OpenedDatabase {
  db: Database
  file: string
  /** Set only when a brand-new database was created; the setup screen must show it once. */
  newRecoveryKey: string | null
}

/**
 * Development: the synthetic database in dev-data/, with the public dev key.
 * Packaged app: %APPDATA%/Clinic Desk/data/clinic.db, with its key kept by Windows.
 */
export function openClinicDatabase(): OpenedDatabase {
  if (!app.isPackaged) {
    const file = resolve(app.getAppPath(), DEV_DB_RELATIVE_PATH)
    const db = openDatabase(file, DEV_DB_KEY)
    migrate(db)
    return { db, file, newRecoveryKey: null }
  }

  const dataDir = join(app.getPath('userData'), 'data')
  const file = join(dataDir, 'clinic.db')
  const keyFile = join(dataDir, 'key.bin')
  let key = loadProtectedKey(keyFile, safeStorage)
  let newRecoveryKey: string | null = null
  if (!key) {
    if (existsSync(file)) throw new MissingKeyError()
    key = generateRecoveryKey()
    saveProtectedKey(keyFile, key, safeStorage)
    newRecoveryKey = key
  }
  const db = openDatabase(file, key)
  migrate(db)
  return { db, file, newRecoveryKey }
}
