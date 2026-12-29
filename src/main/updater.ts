import { app } from 'electron'
import electronUpdater from 'electron-updater'
import log from 'electron-log/main'

const { autoUpdater } = electronUpdater

/**
 * Downloads new versions in the background. Returns what to call when the app closes (normally after
 * clinic hours), once a backup is taken: it installs a downloaded version and says whether there was one.
 */
export function startAutoUpdates(): () => boolean {
  if (!app.isPackaged) return () => false
  autoUpdater.logger = log
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = false

  let ready = false
  autoUpdater.on('update-downloaded', (info) => {
    ready = true
    log.info(`Update ${info.version} downloaded; it installs when the app closes`)
  })
  autoUpdater.on('error', (error) => log.warn('Update check failed', error))
  autoUpdater.checkForUpdates().catch((error) => log.warn('Update check failed', error))

  return () => {
    if (ready) autoUpdater.quitAndInstall(true, false)
    return ready
  }
}
