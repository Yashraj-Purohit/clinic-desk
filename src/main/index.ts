import { app, BrowserWindow, dialog, session } from 'electron'
import log from 'electron-log/main'
import { writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isTestCopy, openClinicDatabase } from './database'
import { registerIpc } from './ipc'
import { Session } from './session'
import { startAutoUpdates } from './updater'
import type { Database } from './db/open'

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
let db: Database | null = null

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

    let key: string
    try {
      const opened = openClinicDatabase()
      db = opened.db
      key = opened.key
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

    // The desk locks after 20 minutes with nothing done; sign in again to continue.
    registerIpc({ db, session: new Session(20 * 60 * 1000), recoveryKey: key, isAppUrl })
    createWindow()

    if (isTestCopy) return // no updates and no opening with Windows on a tester's own PC
    if (app.isPackaged && process.platform === 'win32') {
      app.setLoginItemSettings({ openAtLogin: true })
    }
    startAutoUpdates(async () => {
      // Phase 1: take an encrypted backup here before every update.
      db?.pragma('wal_checkpoint(TRUNCATE)')
    })
  })

  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => {
    if (db?.open) db.close()
  })
}
