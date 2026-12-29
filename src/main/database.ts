import { app, safeStorage } from 'electron'
import { copyFileSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openDatabase, type Database } from './db/open'
import { migrate, SchemaTooNewError } from './db/migrate'
import { generateRecoveryKey, loadProtectedKey, saveProtectedKey } from './db/keys'
import { ensureOtherServices } from './services/catalog'
import { setClinicList } from './services/clinicList'
import { DEV_DB_KEY, DEV_DB_RELATIVE_PATH } from './dev'

/** Only the test copy (electron-builder.test.yml) ships a sample database. */
const sampleFile = join(process.resourcesPath, 'sample.db')
export const isTestCopy = app.isPackaged && existsSync(sampleFile)

export interface OpenedDatabase {
  /** Null when the clinic's data could not be opened; `problem` says why. */
  db: Database | null
  problem?: unknown
  file: string
  /** Kept in memory only, so first-run setup can show it until it is confirmed. */
  key: string | null
  /** The real app only: where Windows keeps the key. */
  protectedKey?: { file: string; save(key: string): void }
}

function prepare(db: Database): Database {
  try {
    migrate(db)
    ensureOtherServices(db)
    setClinicList(db)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

/** Opens the data, or reports why it can't be, so that a backup can be restored. */
function tryOpen(file: string, key: string): Pick<OpenedDatabase, 'db' | 'problem'> {
  try {
    return { db: prepare(openDatabase(file, key)) }
  } catch (error) {
    if (error instanceof SchemaTooNewError) throw error // a newer app is needed, not a backup
    return { db: null, problem: error }
  }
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
    const opened = tryOpen(file, DEV_DB_KEY)
    // Development databases only ever hold invented patients.
    opened.db?.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('synthetic_data', 'true')").run()
    return { ...opened, file, key: DEV_DB_KEY }
  }

  const dataDir = join(app.getPath('userData'), 'data')
  const file = join(dataDir, 'clinic.db')
  if (isTestCopy) {
    if (!existsSync(file)) {
      mkdirSync(dataDir, { recursive: true })
      copyFileSync(sampleFile, `${file}.new`)
      renameSync(`${file}.new`, file) // a copy cut short is never mistaken for the database
    }
    return { ...tryOpen(file, DEV_DB_KEY), file, key: DEV_DB_KEY }
  }
  const keyFile = join(dataDir, 'key.bin')
  const protectedKey = { file: keyFile, save: (k: string) => saveProtectedKey(keyFile, k, safeStorage) }
  let key: string | null = null
  try {
    key = loadProtectedKey(keyFile, safeStorage)
    if (!key && existsSync(file)) throw new Error('The data is here, but this PC no longer holds its key')
  } catch (error) {
    return { db: null, problem: error, file, key: null, protectedKey }
  }
  if (!key) {
    key = generateRecoveryKey()
    protectedKey.save(key)
  }
  return { ...tryOpen(file, key), file, key, protectedKey }
}
