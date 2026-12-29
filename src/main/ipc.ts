import { app, BrowserWindow, dialog, ipcMain, type WebContents } from 'electron'
import log from 'electron-log/main'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Database } from './db/open'
import { schemaVersion } from './db/migrate'
import type { Session } from './session'
import { AppError, isAppError, type IpcResult } from '@shared/errors'
import type { Channel, SystemStatus } from '@shared/ipc'
import type { SessionUser } from '@shared/auth'
import { istDate, istDayBoundsUtc } from '@shared/dates'
import * as auth from './services/auth'
import * as patients from './services/patients'
import * as appts from './services/appointments'
import * as billing from './services/billing'
import { listServices, saveService } from './services/catalog'
import { getClinicSettings, saveClinicSettings } from './services/clinic'
import { closingCsv, closingReport } from './services/reports'
import type { Backups } from './services/backup'
import { audit, getSetting } from './services/audit'
import { bool, id, obj, oneOf } from './services/validate'

type Access = 'public' | 'user' | 'admin'

interface Context {
  /** Present for 'user' and 'admin' handlers. */
  user: SessionUser
  /** The window that asked. */
  sender: WebContents
}

type Handle = (channel: Channel, access: Access, handler: (ctx: Context, ...args: unknown[]) => unknown) => void

export interface IpcDeps {
  db: Database
  session: Session
  backups: Backups
  /** The database key: shown once during setup, until written down and confirmed. */
  recoveryKey: string
  isAppUrl(url: string): boolean
}

/** Every request goes through here: from our own screens only, signed in, with the right role, and no raw errors. */
function handlerFor(session: Session, isAppUrl: IpcDeps['isAppUrl']): Handle {
  return (channel, access, handler) => {
    ipcMain.handle(channel, async (event, ...args): Promise<IpcResult<unknown>> => {
      const url = event.senderFrame?.url ?? ''
      if (!isAppUrl(url)) {
        log.warn(`Blocked ${channel} from ${url}`)
        return { ok: false, code: 'FORBIDDEN', message: 'Not allowed' }
      }
      try {
        const user = session.current()
        if (access !== 'public' && !user) throw new AppError('NOT_SIGNED_IN', 'Please sign in again')
        if (access === 'admin' && user?.role !== 'admin') throw new AppError('FORBIDDEN', 'Only an administrator can do this')
        const data = await handler({ user: user as SessionUser, sender: event.sender }, ...args)
        return { ok: true, data: data === undefined ? null : data }
      } catch (error) {
        if (isAppError(error)) return { ok: false, code: error.code, message: error.message, details: error.details }
        log.error(`${channel} failed`, error)
        return { ok: false, code: 'INTERNAL', message: 'Something went wrong. Nothing was saved. Details are in the log.' }
      }
    })
  }
}

/** When the clinic's data can't be opened, nothing works except restoring. */
export function registerRecoveryIpc({ session, backups, isAppUrl, problem }: Omit<IpcDeps, 'db' | 'recoveryKey'> & { problem: string }): void {
  const handle = handlerFor(session, isAppUrl)
  handle('auth:setupStatus', 'public', () => ({ needsAccount: false, recoveryKeyPending: false, cannotOpen: problem }))
  handle('auth:me', 'public', () => null)
  registerRestore(handle, backups, () => undefined)
}

function registerRestore(handle: Handle, backups: Backups, assertMayRestore: () => void): void {
  handle('backups:list', 'public', () => {
    assertMayRestore()
    return backups.list()
  })
  handle('backups:pick', 'public', async ({ sender }) => {
    assertMayRestore()
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(sender)!, {
      title: 'Choose a Clinic Desk backup',
      properties: ['openFile'],
      filters: [{ name: 'Clinic Desk backup', extensions: ['clinicbackup'] }]
    })
    return canceled || !filePaths[0] ? null : backups.pick(filePaths[0])
  })
  handle('backups:restore', 'public', async ({ user }, backupId, recoveryKey) => {
    assertMayRestore()
    await backups.restore(backupId, recoveryKey, user)
    return null
  })
}

export function registerIpc({ db, session, backups, recoveryKey, isAppUrl }: IpcDeps): void {
  const handle = handlerFor(session, isAppUrl)

  // System -------------------------------------------------------------------------------------
  handle('system:status', 'user', (): SystemStatus => {
    const today = istDate(new Date())
    const { start, end } = istDayBoundsUtc(today)
    const count = (sql: string, ...params: unknown[]) => (db.prepare(sql).get(...params) as { n: number }).n
    return {
      appVersion: app.getVersion(),
      mode: app.isPackaged ? 'production' : 'development',
      schemaVersion: schemaVersion(db),
      encrypted: true,
      syntheticData: getSetting(db, 'synthetic_data') === 'true',
      clinicName: getSetting(db, 'clinic_name') ?? 'Clinic',
      today,
      counts: {
        patients: count('SELECT count(*) n FROM patients WHERE merged_into_id IS NULL'),
        appointmentsToday: count("SELECT count(*) n FROM appointments WHERE starts_at >= ? AND starts_at < ? AND status <> 'cancelled'", start, end),
        completedToday: count("SELECT count(*) n FROM appointments WHERE starts_at >= ? AND starts_at < ? AND status = 'completed'", start, end),
        activeServices: count('SELECT count(*) n FROM services WHERE active = 1')
      }
    }
  })

  // Setup and sign-in --------------------------------------------------------------------------
  handle('auth:setupStatus', 'public', () => auth.setupStatus(db))

  /** Only while setup is unfinished, and once an account exists, only to its administrator. */
  function assertMaySeeRecoveryKey(): void {
    const status = auth.setupStatus(db)
    if (!status.recoveryKeyPending) throw new AppError('FORBIDDEN', 'The recovery key has already been confirmed')
    if (!status.needsAccount && session.current()?.role !== 'admin') throw new AppError('FORBIDDEN', 'Only an administrator can do this')
  }
  handle('auth:recoveryKey', 'public', () => {
    assertMaySeeRecoveryKey()
    return recoveryKey
  })
  handle('auth:confirmRecoveryKey', 'public', (_ctx, typed) => {
    assertMaySeeRecoveryKey()
    auth.confirmRecoveryKey(db, typed, recoveryKey)
    return auth.setupStatus(db)
  })
  handle('auth:createFirstAdmin', 'public', async (_ctx, input) => {
    const user = await auth.createFirstAdmin(db, input)
    session.signIn(user)
    return user
  })
  handle('auth:login', 'public', async (_ctx, username, password) => {
    const user = await auth.login(db, username, password)
    session.signIn(user)
    return user
  })
  handle('auth:logout', 'public', () => {
    session.signOut()
    return null
  })
  handle('auth:me', 'public', () => session.current())
  handle('auth:changePassword', 'user', ({ user }, current, next) => auth.changeOwnPassword(db, user, current, next))

  // Staff (administrator) ----------------------------------------------------------------------
  handle('staff:list', 'admin', () => auth.listStaff(db))
  handle('staff:create', 'admin', ({ user }, input) => auth.createStaff(db, user, input))
  handle('staff:update', 'admin', ({ user }, staffId, input) => auth.updateStaff(db, user, id(staffId), input))
  handle('staff:resetPassword', 'admin', ({ user }, staffId, password) => auth.resetPassword(db, user, id(staffId), password))

  // Patients -----------------------------------------------------------------------------------
  handle('patients:search', 'user', (_ctx, query) => patients.searchPatients(db, query))
  handle('patients:get', 'user', (_ctx, patientId) => patients.getPatient(db, id(patientId)))
  handle('patients:create', 'user', ({ user }, input, confirmed) =>
    patients.createPatient(db, user, obj(input), { confirmedNotDuplicate: bool(confirmed ?? false, 'confirmation') })
  )
  handle('patients:update', 'user', ({ user }, patientId, input) => patients.updatePatient(db, user, id(patientId), input))

  // Appointments -------------------------------------------------------------------------------
  handle('appointments:options', 'user', ({ user }) => appts.bookingOptions(db, user))
  handle('appointments:day', 'user', (_ctx, date) => appts.daySchedule(db, date))
  handle('appointments:week', 'user', (_ctx, date) => appts.weekSchedule(db, date))
  handle('appointments:get', 'user', (_ctx, apptId) => appts.getAppointment(db, id(apptId)))
  handle('appointments:book', 'user', ({ user }, input, confirmed) =>
    appts.bookAppointment(db, user, input, { confirmedSameDay: bool(confirmed ?? false, 'confirmation') })
  )
  handle('appointments:status', 'user', ({ user }, apptId, action, reason) => appts.changeStatus(db, user, id(apptId), action, reason))
  handle('appointments:reschedule', 'user', ({ user }, apptId, input) => appts.rescheduleAppointment(db, user, id(apptId), input))
  handle('appointments:updateLines', 'user', ({ user }, apptId, lines) => appts.updateVisitLines(db, user, id(apptId), lines))

  // Billing ------------------------------------------------------------------------------------
  handle('billing:unbilled', 'user', () => appts.unbilledVisits(db))
  handle('billing:list', 'user', (_ctx, date, query) => billing.listInvoices(db, date, query))
  handle('billing:get', 'user', (_ctx, invoiceId) => billing.getInvoice(db, id(invoiceId)))
  handle('billing:issue', 'user', ({ user }, apptId, payment) => billing.issueInvoice(db, user, id(apptId), payment))
  handle('billing:pay', 'user', ({ user }, invoiceId, payment) => billing.addPayment(db, user, id(invoiceId), payment))
  handle('billing:refund', 'admin', ({ user }, invoiceId, refund) => billing.refundPayment(db, user, id(invoiceId), refund))
  handle('billing:cancel', 'admin', ({ user }, invoiceId, reason) => billing.cancelInvoice(db, user, id(invoiceId), reason))

  // Daily closing report -----------------------------------------------------------------------
  handle('reports:closing', 'user', (_ctx, from, to) => closingReport(db, from, to))
  handle('reports:save', 'user', async ({ user, sender }, formatInput, from, to) => {
    const format = oneOf(formatInput, 'format', ['excel', 'pdf'] as const)
    const report = closingReport(db, from, to)
    // The PDF is the report page itself, as it would print.
    const content = format === 'excel' ? closingCsv(report) : await sender.printToPDF({ pageSize: 'A4', landscape: true, printBackground: true })
    const ext = format === 'excel' ? 'csv' : 'pdf'
    const name = `Daily closing ${report.from}${report.to === report.from ? '' : ` to ${report.to}`}.${ext}`
    const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(sender)!, {
      defaultPath: join(app.getPath('documents'), name),
      filters: [{ name: format === 'excel' ? 'Excel (CSV)' : 'PDF', extensions: [ext] }]
    })
    if (canceled || !filePath) return false
    try {
      await writeFile(filePath, content)
    } catch (error) {
      log.error('Saving the report failed', error)
      throw new AppError('CONFLICT', 'Couldn’t save the file. If it is open in another program, close it and try again.')
    }
    audit(db, { userId: user.id, action: 'report.export', entity: 'report', after: { format, from: report.from, to: report.to } })
    return true
  })

  // Services and prices (administrator) ---------------------------------------------------------
  handle('services:list', 'admin', () => listServices(db))
  handle('services:save', 'admin', ({ user }, serviceId, input) => saveService(db, user, serviceId === null ? null : id(serviceId), input))

  // Settings (administrator) -------------------------------------------------------------------
  handle('settings:clinic', 'admin', () => getClinicSettings(db))
  handle('settings:saveClinic', 'admin', ({ user }, input) => saveClinicSettings(db, user, input))

  // Backups ------------------------------------------------------------------------------------
  handle('backups:status', 'user', () => backups.status())
  handle('backups:run', 'user', async () => {
    await backups.run('always')
    return backups.status()
  })
  handle('backups:chooseFolder', 'admin', async ({ user, sender }) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(sender)!, {
      title: 'Choose the USB drive for backups',
      properties: ['openDirectory', 'createDirectory']
    })
    return canceled || !filePaths[0] ? backups.status() : backups.setFolder(user, filePaths[0])
  })
  // A new PC has no accounts yet, so it may restore before anyone can sign in.
  registerRestore(handle, backups, () => {
    if (!auth.setupStatus(db).needsAccount && session.current()?.role !== 'admin') throw new AppError('FORBIDDEN', 'Only an administrator can do this')
  })
}
