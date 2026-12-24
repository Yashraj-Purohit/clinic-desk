import { app, safeStorage } from 'electron'
import { copyFileSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openDatabase, type Database } from './db/open'
import { migrate } from './db/migrate'
import { generateRecoveryKey, loadProtectedKey, saveProtectedKey } from './db/keys'
import { addClinicList, ensureOtherServices } from './services/catalog'
import { DEV_DB_KEY, DEV_DB_RELATIVE_PATH } from './dev'

export class MissingKeyError extends Error {
  constructor() {
    super('The clinic data is here, but this PC no longer holds its key. Restore it with the printed recovery key.')
    this.name = 'MissingKeyError'
  }
}

/** Only the test copy (electron-builder.test.yml) ships a sample database. */
const sampleFile = join(process.resourcesPath, 'sample.db')
export const isTestCopy = app.isPackaged && existsSync(sampleFile)

export interface OpenedDatabase {
  db: Database
  file: string
  /** Kept in memory only, so first-run setup can show it until it is confirmed. */
  key: string
}

/**
 * Development: the synthetic database in dev-data/ with the public dev key. Set CLINIC_DEV_DB
 * (e.g. dev-data/fresh.db) to try first-run setup on an empty file.
 * Test copy: starts from the invented patients it ships with.
 * Packaged app: %APPDATA%/Clinic Desk/data/clinic.db, with its key kept by Windows.
 */
export function openClinicDatabase(): OpenedDatabase {
  if (!app.isPackaged) {
    const relative = process.env.CLINIC_DEV_DB ?? DEV_DB_RELATIVE_PATH
    if (!relative.startsWith('dev-data/')) throw new Error('CLINIC_DEV_DB must be inside dev-data/')
    const file = resolve(app.getAppPath(), relative)
    const db = openDatabase(file, DEV_DB_KEY)
    migrate(db)
    ensureOtherServices(db)
    addClinicList(db)
    // Development databases only ever hold invented patients.
    db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('synthetic_data', 'true')").run()
    return { db, file, key: DEV_DB_KEY }
  }

  const dataDir = join(app.getPath('userData'), 'data')
  const file = join(dataDir, 'clinic.db')
  if (isTestCopy) {
    if (!existsSync(file)) {
      mkdirSync(dataDir, { recursive: true })
      copyFileSync(sampleFile, `${file}.new`)
      renameSync(`${file}.new`, file) // a copy cut short is never mistaken for the database
    }
    const db = openDatabase(file, DEV_DB_KEY)
    migrate(db)
    ensureOtherServices(db)
    addClinicList(db)
    return { db, file, key: DEV_DB_KEY }
  }
  const keyFile = join(dataDir, 'key.bin')
  let key = loadProtectedKey(keyFile, safeStorage)
  if (!key) {
    if (existsSync(file)) throw new MissingKeyError()
    key = generateRecoveryKey()
    saveProtectedKey(keyFile, key, safeStorage)
  }
  const db = openDatabase(file, key)
  migrate(db)
  ensureOtherServices(db)
  addClinicList(db)
  return { db, file, key }
}
