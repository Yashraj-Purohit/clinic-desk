import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import log from 'electron-log/main'
import type { Database } from './db/open'
import { schemaVersion } from './db/migrate'
import { IPC, type SystemStatus } from '@shared/ipc'
import { istDate, istDayBoundsUtc } from '@shared/dates'

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

/** Registers a handler that answers only our own screens, and never leaks internal errors. */
export function makeHandle(isAppUrl: (url: string) => boolean) {
  return (channel: string, handler: Handler): void => {
    ipcMain.handle(channel, async (event, ...args) => {
      const url = event.senderFrame?.url ?? ''
      if (!isAppUrl(url)) {
        log.warn(`Blocked ${channel} from ${url}`)
        throw new Error('Not allowed')
      }
      try {
        return await handler(event, ...args)
      } catch (error) {
        log.error(`${channel} failed`, error)
        throw new Error(error instanceof Error && error.name !== 'Error' ? error.message : 'Something went wrong. Details are in the log.')
      }
    })
  }
}

export function registerIpc(db: Database, isAppUrl: (url: string) => boolean): void {
  const handle = makeHandle(isAppUrl)
  const setting = db.prepare<[string], { value: string }>('SELECT value FROM settings WHERE key = ?')
  const count = (sql: string, ...params: unknown[]): number => (db.prepare(sql).get(...params) as { n: number }).n

  handle(IPC.systemStatus, (): SystemStatus => {
    const today = istDate(new Date())
    const { start, end } = istDayBoundsUtc(today)
    return {
      appVersion: app.getVersion(),
      mode: app.isPackaged ? 'production' : 'development',
      schemaVersion: schemaVersion(db),
      encrypted: true,
      syntheticData: setting.get('synthetic_data')?.value === 'true',
      clinicName: setting.get('clinic_name')?.value ?? 'Clinic',
      today,
      counts: {
        patients: count('SELECT count(*) n FROM patients WHERE merged_into_id IS NULL'),
        appointmentsToday: count(
          "SELECT count(*) n FROM appointments WHERE starts_at >= ? AND starts_at < ? AND status <> 'cancelled'",
          start,
          end
        ),
        completedToday: count("SELECT count(*) n FROM appointments WHERE starts_at >= ? AND starts_at < ? AND status = 'completed'", start, end),
        activeServices: count('SELECT count(*) n FROM services WHERE active = 1')
      }
    }
  })
}
