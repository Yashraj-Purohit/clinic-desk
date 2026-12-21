import { app } from 'electron'
import electronUpdater from 'electron-updater'
import log from 'electron-log/main'

const { autoUpdater } = electronUpdater

/**
 * Downloads new versions in the background. An update is installed only when the app quits
 * (normally after clinic hours), and only after `beforeInstall` has run — in phase 1 that is
 * "take a backup first". If anything fails, the app keeps running the current version.
 */
export function startAutoUpdates(beforeInstall: () => Promise<void>): void {
  if (!app.isPackaged) return
  autoUpdater.logger = log
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = false

  let ready = false
  let installing = false
  autoUpdater.on('update-downloaded', (info) => {
    ready = true
    log.info(`Update ${info.version} downloaded; it installs when the app closes`)
  })
  autoUpdater.on('error', (error) => log.warn('Update check failed', error))

  app.on('before-quit', (event) => {
    if (!ready || installing) return
    event.preventDefault()
    installing = true
    beforeInstall()
      .then(() => autoUpdater.quitAndInstall(true, false))
      .catch((error) => {
        log.error('Pre-update step failed; skipping this update', error)
        ready = false
        app.quit()
      })
  })

  autoUpdater.checkForUpdates().catch((error) => log.warn('Update check failed', error))
}
