import { app, BrowserWindow, dialog, session } from 'electron'
import log from 'electron-log/main'
import { writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isTestCopy, openClinicDatabase } from './database'
import { registerIpc, registerRecoveryIpc } from './ipc'
import { Backups } from './services/backup'
import { Session } from './session'
import { startAutoUpdates } from './updater'
import type { OpenedDatabase } from './database'

log.initialize()
log.info(`Clinic Desk ${app.getVersion()} starting`)

const rendererDir = join(import.meta.dirname, '../renderer')
const devServerUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL

/** Our own screens: the dev server in development, the bundled files when packaged. */
function isAppUrl(url: string): boolean {
  if (devServerUrl) return url.startsWith(devServerUrl)
  return url.startsWith(pathToFileURL(rendererDir + sep).href)
}

if (!app.isPackaged && process.env.CLINIC_BACKGROUND && process.platform === 'darwin') app.setActivationPolicy('accessory')

let mainWindow: BrowserWindow | null = null
let backups: Backups | null = null
let installUpdate: (() => boolean) | null = null
let closing = false

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'Clinic Desk',
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: true
    }
  })
  mainWindow.once('ready-to-show', () => {
    // The automated checks open behind other windows, so keys typed elsewhere can't land in them.
    if (!app.isPackaged && process.env.CLINIC_BACKGROUND) return mainWindow?.showInactive()
    mainWindow?.maximize()
    mainWindow?.show()
  })
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault()
  })
  mainWindow.on('closed', () => (mainWindow = null))

  if (devServerUrl) mainWindow.loadURL(devServerUrl)
  else mainWindow.loadFile(join(rendererDir, 'index.html'))

  const smokeArg = process.argv.find((arg) => arg.startsWith('--smoke-test='))
  if (smokeArg) runSmokeTest(mainWindow, smokeArg.slice('--smoke-test='.length))
}

/** `electron . --smoke-test=out/smoke.png`: render the dashboard, save a screenshot and the page text, quit. */
function runSmokeTest(win: BrowserWindow, pngPath: string): void {
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 2000))
      const text: string = await win.webContents.executeJavaScript('document.body.innerText')
      writeFileSync(pngPath, (await win.webContents.capturePage()).toPNG())
      log.info(`SMOKE-TEXT ${JSON.stringify(text)}`)
      console.log(`SMOKE OK ${pngPath}\n${text}`)
      app.exit(0)
    } catch (error) {
      console.error('SMOKE FAILED', error)
      app.exit(1)
    }
  })
}

if (!app.requestSingleInstanceLock()) {
  // Two copies must never write the same data file.
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault())
  })

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))

    let opened: OpenedDatabase
    try {
      opened = openClinicDatabase()
      log.info(`Data file: ${opened.file}`)
    } catch (error) {
      log.error('Could not open the clinic data', error)
      dialog.showErrorBox(
        'Clinic Desk could not open its data',
        `${error instanceof Error ? error.message : String(error)}\n\nNothing has been changed. Please call your support contact.\nLog file: ${log.transports.file.getFile().path}`
      )
      app.quit()
      return
    }

    backups = new Backups({
      ...opened,
      folderName: isTestCopy ? 'Clinic Desk Test Backups' : 'Clinic Desk Backups',
      onError: (message, error) => log.error(message, error),
      restart: () =>
        setTimeout(() => {
          if (!process.env.CLINIC_BACKGROUND) app.relaunch()
          app.exit(0)
        }, 2500) // long enough to read that it worked
    })
    // The desk locks after 20 minutes with nothing done; sign in again to continue.
    const desk = { session: new Session(20 * 60 * 1000), backups, isAppUrl }
    if (opened.db && opened.key) registerIpc({ ...desk, db: opened.db, recoveryKey: opened.key })
    else {
      log.error('Could not open the clinic data; offering to restore', opened.problem)
      registerRecoveryIpc({ ...desk, problem: opened.problem instanceof Error ? opened.problem.message : String(opened.problem) })
    }
    createWindow()
    // Soon after opening, so a USB drive plugged in overnight catches up; then it decides for itself what is due.
    setTimeout(() => void backups?.run('timer'), 15_000)
    setInterval(() => void backups?.run('timer'), 15 * 60 * 1000)
    app.on('will-quit', () => {
      if (opened.db?.open) opened.db.close()
    })

    if (isTestCopy) return // no updates and no opening with Windows on a tester's own PC
    if (app.isPackaged && process.platform === 'win32') {
      app.setLoginItemSettings({ openAtLogin: true })
    }
    installUpdate = startAutoUpdates()
  })

  app.on('window-all-closed', () => app.quit())
  // Closing waits for a backup. An update is installed only once there is one.
  app.on('before-quit', (event) => {
    if (closing || !backups) return
    event.preventDefault()
    closing = true
    void backups.run('changed').then((saved) => {
      if (!saved || !installUpdate?.()) app.quit()
    })
  })
}
