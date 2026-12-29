import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { copyFile, open, readFile, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { AppError } from '@shared/errors'
import type { BackupFile, BackupStatus } from '@shared/backups'
import type { SessionUser } from '@shared/auth'
import { istDate } from '@shared/dates'
import { normalizeRecoveryKey } from '../db/keys'
import { LATEST_VERSION, schemaVersion } from '../db/migrate'
import { openDatabase, WrongKeyError, type Database } from '../db/open'
import { audit, getSetting, setSetting } from './audit'

const HOUR = 60 * 60 * 1000
const EVERY = 2 * HOUR
const KEEP_DAYS = 60
/** The most recent days keep every backup; older ones keep only the day's last. */
const KEEP_ALL_DAYS = 3
const DRIVE_LATE = 48 * HOUR
const NAME = /^clinic-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})\.clinicbackup$/

/** Named by clinic time, so the files sort by date and make sense in Windows too. */
function backupName(now: Date): string {
  const time = new Date(now.getTime() + 5.5 * HOUR).toISOString().slice(11, 19).replace(/:/g, '')
  return `clinic-${istDate(now)}-${time}.clinicbackup`
}

function takenAt(name: string): string | null {
  const m = NAME.exec(name)
  return m && new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}+05:30`).toISOString()
}

/** Newest first. A folder that isn't there has none. */
function backupsIn(dir: string | null): string[] {
  if (!dir || !existsSync(dir)) return []
  try {
    return readdirSync(dir)
      .filter((n) => NAME.test(n))
      .sort()
      .reverse()
  } catch {
    return [] // a drive pulled out just now; writing to it says what is wrong
  }
}

function prune(dir: string): void {
  const days: string[] = []
  for (const name of backupsIn(dir)) {
    const day = NAME.exec(name)![1]
    const lastOfDay = !days.includes(day)
    if (lastOfDay) days.push(day)
    if (days.length > KEEP_DAYS || (!lastOfDay && days.length > KEEP_ALL_DAYS)) rmSync(join(dir, name))
  }
}

async function flushToDisk(file: string): Promise<void> {
  const handle = await open(file, 'r+')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

const hash = async (file: string) => createHash('sha256').update(await readFile(file)).digest('hex')

function assertSound(db: Database): void {
  if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('The copy is damaged')
}

export interface BackupOptions {
  /** Null when the clinic's data could not be opened: then only restoring works. */
  db: Database | null
  file: string
  key: string | null
  /** Folder made on the USB drive. The test copy's differs, so the two never mix. */
  folderName: string
  /** The real app: Windows keeps the key in this file. Without it (test copy) the key can't change. */
  protectedKey?: { file: string; save(key: string): void }
  /** After a restore the app must start again on the new data. */
  restart(): void
  onError(message: string, error: unknown): void
}

/** Encrypted copies of the whole database, on this PC and in a second place, and putting one back. */
export class Backups {
  readonly localDir: string
  private queue: Promise<unknown> = Promise.resolve()
  /** SQLite's count of changes at the last backup; -1 makes the first check of a run take one. */
  private savedChanges = -1
  private localProblem: string | null = null
  private folderProblem: string | null = null
  private picked: string | null = null

  constructor(private readonly o: BackupOptions) {
    this.localDir = o.file.replace(/\.db$/, '') + '-backups'
  }

  private get folder(): string | null {
    return this.o.db?.open ? getSetting(this.o.db, 'backup_folder') : null
  }

  /**
   * 'always': the button. 'changed': closing the app. 'timer': only when something changed and the
   * last one is two hours old. Each also copies the newest to the second place if it isn't there yet.
   * Never throws. True when everything entered so far is in a backup on this PC.
   */
  run(when: 'always' | 'changed' | 'timer', now = new Date()): Promise<boolean> {
    const result = this.queue.then(() => this.runNow(when, now))
    this.queue = result
    return result
  }

  private async runNow(when: 'always' | 'changed' | 'timer', now: Date): Promise<boolean> {
    const db = this.o.db
    if (!db?.open) return false
    const changes = (db.prepare('SELECT total_changes() n').get() as { n: number }).n
    const newest = backupsIn(this.localDir)[0]
    const recent = newest !== undefined && Math.abs(now.getTime() - Date.parse(takenAt(newest)!)) < EVERY
    if (when === 'always' || (changes !== this.savedChanges && !(when === 'timer' && recent && !this.localProblem))) {
      try {
        await this.saveLocal(db, now)
        this.savedChanges = changes
        this.localProblem = null
      } catch (error) {
        this.localProblem = (error as NodeJS.ErrnoException).code === 'ENOSPC' || /full/i.test(String(error)) ? 'this PC’s disk is full' : 'the file could not be saved'
        this.o.onError('Backup failed', error)
      }
    }
    await this.copyToFolder()
    return this.savedChanges === changes
  }

  private async saveLocal(db: Database, now: Date): Promise<void> {
    mkdirSync(this.localDir, { recursive: true })
    const file = join(this.localDir, backupName(now))
    const part = `${file}.part`
    rmSync(part, { force: true })
    // Keeps the encryption and key, and is complete even while the app is in use.
    db.prepare('VACUUM INTO ?').run(part)
    const copy = openDatabase(part, this.o.key!, { readonly: true })
    try {
      assertSound(copy)
    } finally {
      copy.close()
    }
    await flushToDisk(part)
    await rename(part, file) // only a checked file ever gets a backup's name
    prune(this.localDir)
  }

  private async copyToFolder(): Promise<void> {
    const folder = this.folder
    const newest = backupsIn(this.localDir)[0]
    // The drive itself must be there: never make its folder somewhere else.
    if (!folder || !newest || !existsSync(dirname(folder))) return
    try {
      if (!existsSync(join(folder, newest))) {
        mkdirSync(folder, { recursive: true })
        const part = join(folder, `${newest}.part`)
        await rm(part, { force: true })
        await copyFile(join(this.localDir, newest), part)
        await flushToDisk(part)
        if ((await hash(part)) !== (await hash(join(this.localDir, newest)))) throw new Error('The copy on the drive is different')
        await rename(part, join(folder, newest))
        prune(folder)
      }
      this.folderProblem = null
    } catch (error) {
      this.folderProblem = (error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'it is full' : 'it could not be written to'
      this.o.onError('Copying the backup to the second place failed', error)
    }
  }

  status(now = new Date()): BackupStatus {
    const folder = this.folder
    const folderConnected = folder !== null && existsSync(dirname(folder))
    const newest = backupsIn(this.localDir)[0]
    const folderNewest = backupsIn(folder)[0]
    const folderLastAt = folderNewest ? takenAt(folderNewest) : null
    // Remembered, because an unplugged drive can't be asked.
    if (folderLastAt && this.o.db && getSetting(this.o.db, 'backup_folder_last') !== folderLastAt) setSetting(this.o.db, 'backup_folder_last', folderLastAt)
    const lastCopy = folderLastAt ?? (this.o.db && folder ? getSetting(this.o.db, 'backup_folder_last') : null)
    return {
      lastAt: newest ? takenAt(newest) : null,
      folder,
      folderConnected,
      folderLastAt: lastCopy,
      sameDisk: folderConnected && statSync(dirname(folder)).dev === statSync(dirname(this.o.file)).dev,
      warning: this.warning(folder, folderConnected, lastCopy, now)
    }
  }

  private warning(folder: string | null, connected: boolean, lastCopy: string | null, now: Date): string | null {
    if (this.localProblem) return `The last backup failed: ${this.localProblem}. Please tell the administrator.`
    if (!folder) return 'Backups are only on this PC. If it breaks, they are lost with it. An administrator can add a USB drive under Backups.'
    if (connected && this.folderProblem) return `The backup drive has a problem: ${this.folderProblem}. Please tell the administrator.`
    const late = lastCopy === null ? Infinity : now.getTime() - Date.parse(lastCopy)
    if (late <= DRIVE_LATE) return null
    const since = lastCopy === null ? 'There is no copy on the backup drive yet.' : `The backup drive has had no new copy for ${Math.floor(late / (24 * HOUR))} days.`
    return connected ? since : `${since} Please plug it in.`
  }

  /** The administrator picks the USB drive (or any folder); backups go in a folder of ours on it. */
  async setFolder(user: SessionUser, chosen: string): Promise<BackupStatus> {
    const db = this.o.db!
    const folder = basename(chosen) === this.o.folderName ? chosen : join(chosen, this.o.folderName)
    if (folder === this.localDir) throw new AppError('INVALID', 'Backups are already kept there. Choose a USB drive.')
    try {
      mkdirSync(folder, { recursive: true })
    } catch {
      throw new AppError('INVALID', 'Clinic Desk can’t save to that place. Choose another drive or folder.')
    }
    const before = this.folder
    setSetting(db, 'backup_folder', folder)
    setSetting(db, 'backup_folder_last', '')
    audit(db, { userId: user.id, action: 'backup.folder', entity: 'settings', before: { folder: before }, after: { folder } })
    this.folderProblem = null
    await this.run('always')
    return this.status()
  }

  /** Newest first; the same backup in both places is listed once. */
  list(): BackupFile[] {
    const local = new Set(backupsIn(this.localDir))
    const drive = new Set(backupsIn(this.folder))
    const files = [...new Set([...local, ...drive])].sort().reverse()
    const found = files.map((name) => ({
      id: name,
      takenAt: takenAt(name),
      label: local.has(name) && drive.has(name) ? 'This PC and backup drive' : local.has(name) ? 'This PC' : 'Backup drive'
    }))
    // Windows lost the key, but the data itself is fine: the printed key opens it.
    return !this.o.key && existsSync(this.o.file) ? [{ id: 'current', takenAt: null, label: 'The clinic’s data on this PC' }, ...found] : found
  }

  /** A file chosen in the open dialog; its path never goes to the screen and back. */
  pick(path: string): BackupFile {
    this.picked = path
    return { id: 'picked', takenAt: takenAt(basename(path)), label: basename(path) }
  }

  private pathOf(id: unknown): string {
    if (id === 'picked' && this.picked) return this.picked
    if (id === 'current' && !this.o.key) return this.o.file
    if (typeof id === 'string' && NAME.test(id)) {
      const path = [this.localDir, this.folder].map((dir) => dir && join(dir, id)).find((p) => p && existsSync(p))
      if (path) return path
    }
    throw new AppError('NOT_FOUND', 'That backup is no longer there. If it is on the USB drive, plug it in.')
  }

  /**
   * Replaces the clinic's data with a backup. The backup is copied and checked first, today's data is
   * backed up, and the old file is set aside, not deleted. Then the app starts again.
   */
  async restore(id: unknown, typedKey: unknown, user: SessionUser | null): Promise<void> {
    const source = this.pathOf(id)
    const { file, protectedKey } = this.o
    const staged = `${file}.restoring`
    const clean = () => ['', '-wal', '-shm'].forEach((s) => rmSync(staged + s, { force: true }))
    clean()
    let key: string
    try {
      key = this.stage(source, staged, typedKey, user)
      if (key !== this.o.key && !protectedKey) throw new AppError('INVALID', 'That backup belongs to another copy of Clinic Desk, so it can’t be restored here.')
      if (this.o.db && !(await this.run('always'))) {
        throw new AppError('CONFLICT', 'Nothing was restored, because today’s data could not be backed up first. Check that this PC’s disk isn’t full.')
      }
    } catch (error) {
      clean()
      throw error
    }

    const aside = `${file.replace(/\.db$/, '')}-before-restore-${Date.now()}`
    const undo: Array<() => void> = []
    const setAside = (from: string, to: string) => {
      if (!existsSync(from)) return
      renameSync(from, to)
      undo.push(() => renameSync(to, from))
    }
    this.o.db?.close()
    try {
      for (const s of ['', '-wal', '-shm']) setAside(file + s, `${aside}.db${s}`)
      if (protectedKey && key !== this.o.key) {
        setAside(protectedKey.file, `${aside}.key`)
        undo.push(() => rmSync(protectedKey.file, { force: true }))
        protectedKey.save(key)
      }
      renameSync(staged, file)
    } catch (error) {
      this.o.onError('Restore failed; putting the old data back', error)
      undo.reverse().forEach((step) => step())
      clean()
      throw new AppError('CONFLICT', 'The backup could not be put in place. Nothing was changed. Clinic Desk will start again.')
    } finally {
      this.o.restart()
    }
  }

  /** Copies the backup next to the data and proves it opens and is whole. Returns its key. */
  private stage(source: string, staged: string, typedKey: unknown, user: SessionUser | null): string {
    let key = this.o.key
    if (typeof typedKey === 'string' && typedKey.trim()) {
      try {
        key = normalizeRecoveryKey(typedKey)
      } catch (error) {
        throw new AppError('INVALID', (error as Error).message, { needsKey: true })
      }
    }
    if (!key) throw new AppError('INVALID', 'Type the recovery key from the clinic’s printed copy.', { needsKey: true })
    copyFileSync(source, staged)
    if (existsSync(`${source}-wal`)) copyFileSync(`${source}-wal`, `${staged}-wal`)
    let copy: Database
    try {
      copy = openDatabase(staged, key)
    } catch (error) {
      if (!(error instanceof WrongKeyError)) throw error
      throw new AppError('INVALID', 'That key doesn’t open this file. Check the recovery key, and that the file is a Clinic Desk backup.', { needsKey: true })
    }
    try {
      if (schemaVersion(copy) > LATEST_VERSION) throw new AppError('INVALID', 'That backup is from a newer version of Clinic Desk. Install the newest version first.')
      try {
        assertSound(copy)
        copy.prepare('SELECT count(*) FROM patients').get()
        audit(copy, { userId: null, action: 'backup.restored', entity: 'settings', after: { from: basename(source), by: user?.username ?? null } })
      } catch (error) {
        this.o.onError('A backup failed its check', error)
        throw new AppError('INVALID', 'That file is damaged or isn’t a Clinic Desk backup. Choose another one.')
      }
    } finally {
      copy.close()
    }
    return key
  }
}
