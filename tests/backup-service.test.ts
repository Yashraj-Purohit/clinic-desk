import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Backups, type BackupOptions } from '../src/main/services/backup'
import { generateRecoveryKey } from '../src/main/db/keys'
import { LATEST_VERSION, migrate } from '../src/main/db/migrate'
import { openDatabase, type Database } from '../src/main/db/open'
import { addDays } from '../src/shared/dates'
import { receptionUser } from './helpers'
import type { SessionUser } from '../src/shared/auth'

const T = (iso: string) => new Date(`${iso}+05:30`)
let dir: string
let usb: string
let key: string
let user: SessionUser
let open: Database[]
let restarts: number

const db = (file: string, k = key) => {
  const d = openDatabase(file, k)
  open.push(d)
  return d
}
/** Read only: opening to write would leave files beside a backup. */
const look = (file: string, k = key) => {
  const d = openDatabase(file, k, { readonly: true })
  open.push(d)
  return d
}
const setName = (d: Database, v: string) => d.prepare("INSERT INTO settings (key, value) VALUES ('clinic_name', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(v)
const nameIn = (file: string, k = key) => (look(file, k).prepare("SELECT value FROM settings WHERE key = 'clinic_name'").get() as { value: string }).value
const make = (over: Partial<BackupOptions> = {}) =>
  new Backups({ db: null, file: join(dir, 'clinic.db'), key, folderName: 'Clinic Desk Backups', restart: () => restarts++, onError: () => undefined, ...over })
const files = (d: string) => readdirSync(d).sort()

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clinic-backup-'))
  usb = join(dir, 'usb')
  mkdirSync(usb)
  key = generateRecoveryKey()
  open = []
  restarts = 0
})
afterEach(() => {
  open.forEach((d) => d.open && d.close())
  rmSync(dir, { recursive: true, force: true })
})

function clinic(): Database {
  const d = db(join(dir, 'clinic.db'))
  migrate(d)
  user = receptionUser(d)
  setName(d, 'First')
  return d
}

it('backs up encrypted, only when something changed, every two hours or on closing', async () => {
  const d = clinic()
  const b = make({ db: d })
  expect(await b.run('timer', T('2026-12-29T10:00:00'))).toBe(true)
  expect(files(b.localDir)).toEqual(['clinic-2026-12-29-100000.clinicbackup'])
  const file = join(b.localDir, files(b.localDir)[0])
  expect(readFileSync(file).includes('First')).toBe(false)
  expect(() => openDatabase(file, generateRecoveryKey(), { readonly: true })).toThrow()
  expect(nameIn(file)).toBe('First')

  await b.run('timer', T('2026-12-29T13:00:00'))
  await b.run('changed', T('2026-12-29T13:00:00'))
  expect(files(b.localDir)).toHaveLength(1)
  setName(d, 'Second')
  await b.run('timer', T('2026-12-29T11:00:00'))
  expect(files(b.localDir)).toHaveLength(1)
  await b.run('timer', T('2026-12-29T12:00:00'))
  setName(d, 'Third')
  await b.run('changed', T('2026-12-29T12:05:00'))
  expect(files(b.localDir)).toEqual(['100000', '120000', '120500'].map((t) => `clinic-2026-12-29-${t}.clinicbackup`))
  expect(b.status().lastAt).toBe('2026-12-29T06:35:00.000Z')
})

it('copies to the USB drive, catches up when it is plugged in again, and warns when it is late', async () => {
  const b = make({ db: clinic() })
  expect(b.status()).toMatchObject({ folder: null, warning: null })
  const s = await b.setFolder(user, usb)
  const folder = join(usb, 'Clinic Desk Backups')
  expect(s).toMatchObject({ folder, folderConnected: true, sameDisk: true, warning: null })
  expect(files(folder)).toEqual(files(b.localDir))

  rmSync(usb, { recursive: true })
  await b.run('always')
  expect(existsSync(usb)).toBe(false)
  expect(b.status()).toMatchObject({ folderConnected: false, warning: null })
  expect(b.status(new Date(Date.now() + 3.5 * 86400000)).warning).toBe('The backup drive has had no new copy for 3 days. Please plug it in.')
  mkdirSync(usb)
  await b.run('timer')
  expect(files(folder)).toEqual(files(b.localDir).slice(-1))
})

it('says so when a backup fails, and recovers', async () => {
  const b = make({ db: clinic() })
  writeFileSync(b.localDir, 'in the way')
  expect(await b.run('changed')).toBe(false)
  expect(b.status().warning).toMatch(/last backup failed/)
  rmSync(b.localDir)
  expect(await b.run('timer')).toBe(true)
  expect(b.status().warning).toBeNull()
})

it('keeps every backup for 3 days, then one a day for 60 days, and leaves other files alone', async () => {
  const b = make({ db: clinic() })
  mkdirSync(b.localDir)
  for (let i = 1; i <= 70; i++) for (const t of ['100000', '180000']) writeFileSync(join(b.localDir, `clinic-${addDays('2026-12-29', -i)}-${t}.clinicbackup`), '')
  writeFileSync(join(b.localDir, 'notes.txt'), '')
  await b.run('always', T('2026-12-29T10:00:00'))
  const left = files(b.localDir)
  expect(left).toContain('notes.txt')
  expect(left).toHaveLength(1 + 1 + 2 * 2 + 57)
  expect(left).not.toContain('clinic-2026-12-26-100000.clinicbackup')
  expect(left).toContain('clinic-2026-12-26-180000.clinicbackup')
})

it('restores a backup, after backing up today’s data and setting the old file aside', async () => {
  const d = clinic()
  const b = make({ db: d })
  await b.run('always', T('2026-12-28T10:00:00'))
  setName(d, 'Today')
  await b.restore('clinic-2026-12-28-100000.clinicbackup', null, user)
  expect(restarts).toBe(1)
  expect(d.open).toBe(false)
  expect(nameIn(join(dir, 'clinic.db'))).toBe('First')
  expect(open.at(-1)!.prepare("SELECT after FROM audit_logs WHERE action = 'backup.restored'").get()).toEqual({ after: '{"from":"clinic-2026-12-28-100000.clinicbackup","by":"desk"}' })
  expect(nameIn(join(dir, files(dir).find((f) => /before-restore-\d+\.db$/.test(f))!))).toBe('Today')
  expect(nameIn(join(b.localDir, files(b.localDir).at(-1)!))).toBe('Today')
  expect(await b.run('always')).toBe(false)
})

it('refuses a wrong key, a damaged file, a newer version and a made-up name, changing nothing', async () => {
  const d = clinic()
  const b = make({ db: d })
  await b.run('always', T('2026-12-28T10:00:00'))
  const good = join(b.localDir, files(b.localDir)[0])
  await expect(b.restore('../clinic.db', null, user)).rejects.toThrow(/no longer there/)
  await expect(b.restore('current', null, user)).rejects.toThrow(/no longer there/)
  await expect(b.restore(b.pick(good).id, generateRecoveryKey(), user)).rejects.toMatchObject({ details: { needsKey: true } })
  await expect(b.restore('picked', 'ABC', user)).rejects.toThrow(/not complete/)
  const bytes = readFileSync(good)
  bytes.fill(7, 20000, 30000)
  writeFileSync(join(dir, 'bad'), bytes)
  await expect(b.restore(b.pick(join(dir, 'bad')).id, null, user)).rejects.toThrow(/damaged/)
  const newer = db(join(dir, 'newer.db'))
  migrate(newer)
  newer.pragma(`user_version = ${LATEST_VERSION + 1}`)
  newer.close()
  await expect(b.restore(b.pick(join(dir, 'newer.db')).id, null, user)).rejects.toThrow(/newer version/)
  expect(restarts).toBe(0)
  expect(d.open).toBe(true)
  expect(files(dir).filter((f) => /restor/.test(f))).toEqual([])
})

it('moves to a new PC with the printed key, and takes that key over', async () => {
  const b = make({ db: clinic() })
  await b.run('always')
  const backup = join(b.localDir, files(b.localDir)[0])
  const pc = join(dir, 'newpc')
  mkdirSync(pc)
  const newKey = generateRecoveryKey()
  const empty = db(join(pc, 'clinic.db'), newKey)
  migrate(empty)
  const keyFile = join(pc, 'key.bin')
  writeFileSync(keyFile, newKey)
  const fresh = (protectedKey?: BackupOptions['protectedKey']) => make({ db: empty, file: join(pc, 'clinic.db'), key: newKey, protectedKey })
  await expect(fresh().restore(fresh().list()[0]?.id, null, null)).rejects.toThrow()
  const test = fresh()
  await expect(test.restore(test.pick(backup).id, key, null)).rejects.toThrow(/another copy/)

  // Saving the key fails: everything goes back as it was.
  const broken = fresh({ file: keyFile, save: () => { throw new Error('no') } })
  await expect(broken.restore(broken.pick(backup).id, key, null)).rejects.toThrow(/Nothing was changed/)
  expect(readFileSync(keyFile, 'utf8')).toBe(newKey)
  db(join(pc, 'clinic.db'), newKey).close()

  const real = make({ db: db(join(pc, 'clinic.db'), newKey), file: join(pc, 'clinic.db'), key: newKey, protectedKey: { file: keyFile, save: (k) => writeFileSync(keyFile, k) } })
  await real.restore(real.pick(backup).id, key.toLowerCase().replace(/-/g, ' '), null)
  expect(readFileSync(keyFile, 'utf8')).toBe(key)
  expect(nameIn(join(pc, 'clinic.db'))).toBe('First')
})

it('opens data whose key Windows has lost, with the printed key', async () => {
  // As a power cut leaves it: closed by nobody, with part of it still in the -wal file.
  const d = clinic()
  const files = ['clinic.db', 'clinic.db-wal'].map((name) => [join(dir, name), readFileSync(join(dir, name))] as const)
  expect(files[1][1].length).toBeGreaterThan(0)
  d.close()
  files.forEach(([file, bytes]) => writeFileSync(file, bytes))
  const keyFile = join(dir, 'key.bin')
  const b = make({ key: null, protectedKey: { file: keyFile, save: (k) => writeFileSync(keyFile, k) } })
  expect(b.list()).toEqual([{ id: 'current', takenAt: null, label: 'The clinic’s data on this PC' }])
  await expect(b.restore('current', null, null)).rejects.toMatchObject({ details: { needsKey: true } })
  await b.restore('current', key, null)
  expect(nameIn(join(dir, 'clinic.db'))).toBe('First')
  expect(readFileSync(keyFile, 'utf8')).toBe(key)
})

it('does not offer damaged data as a backup of itself', () => {
  writeFileSync(join(dir, 'clinic.db'), 'damaged')
  expect(make().list()).toEqual([])
})
