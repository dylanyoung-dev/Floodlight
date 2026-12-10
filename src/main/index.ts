import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { join } from 'path'
import type { Drift, RepoConfig, Settings, Snapshot, UpdateState } from '../shared/types'
import { getSettings, saveSettings } from './settings'
import { drift, scanRepo } from './scan'
import { detectRepo } from './detect'
import { getConfig, latestSnapshot, previousSnapshot, saveConfig, saveSnapshot } from './repos'
import { checkForUpdatesNow, installUpdateNow, startUpdater, updateState } from './updater'
import { log } from './log'
import appIcon from '../../resources/icon.png?asset'

// Pin the data folder so dev runs and an installed copy share settings and snapshots, whatever product
// name the installer uses. FLOODLIGHT_USER_DATA points a copy elsewhere (testing).
app.setPath('userData', process.env.FLOODLIGHT_USER_DATA || join(app.getPath('appData'), 'floodlight'))

// One copy per data folder. A second launch shows the running window.
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
})

let win: BrowserWindow | null = null
const send = (channel: string, ...args: unknown[]): void => win?.webContents.send(channel, ...args)

// The window buttons sit on the app's own top bar: transparent, so the bar's colour shows through.
const titleBarColors = (): Electron.TitleBarOverlay => ({ color: '#00000000', symbolColor: '#F2F2F0', height: 52 })

function createWindow(): void {
  nativeTheme.themeSource = 'dark' // Floodlight is dark only (Graphite and lime)
  win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#0A0A0A',
    icon: appIcon,
    title: 'Floodlight',
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBarColors(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })
  win.on('ready-to-show', () => win?.show())
  win.on('closed', () => (win = null))
  // Links open in the browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

// ---- snapshots ----
// Kept per repo by repos.ts, so switching repos keeps each one's history and drift.
function currentSnapshot(): { snapshot: Snapshot | null; drift: Drift | null } {
  const { repoPath } = getSettings()
  const latest = repoPath && getConfig(repoPath) ? latestSnapshot(repoPath) : null
  if (!repoPath || !latest) return { snapshot: null, drift: null }
  return { snapshot: latest, drift: drift(previousSnapshot(repoPath), latest) }
}

function refresh(): { snapshot: Snapshot; drift: Drift | null } | { error: string } {
  const { repoPath } = getSettings()
  if (!repoPath) return { error: 'Choose a repo in Settings first.' }
  const config = getConfig(repoPath)
  if (!config) return { error: 'Set up this repo first.' }
  try {
    const t = Date.now()
    const next = scanRepo(repoPath, config)
    const prev = saveSnapshot(repoPath, next)
    log.info(`scan: ${repoPath} @ ${next.commit ?? '?'}, ${next.surfaces.length} surfaces in ${Date.now() - t} ms`)
    return { snapshot: next, drift: drift(prev, next) }
  } catch (err) {
    log.error('scan failed', err)
    return { error: (err as Error).message }
  }
}

// ---- IPC ----
ipcMain.handle('settings:get', () => getSettings())
ipcMain.handle('settings:save', (_e, update: Partial<Settings>) => saveSettings(update))
ipcMain.handle('settings:pickRepo', async () => {
  const res = await dialog.showOpenDialog(win!, { title: 'Choose the repo to map', properties: ['openDirectory'] })
  if (res.canceled || !res.filePaths[0]) return null
  saveSettings({ repoPath: res.filePaths[0] })
  return res.filePaths[0]
})
ipcMain.handle('repo:config', () => {
  const { repoPath } = getSettings()
  return repoPath ? getConfig(repoPath) : null
})
ipcMain.handle('repo:detect', () => {
  const { repoPath } = getSettings()
  if (!repoPath) return { error: 'Choose a repo first.' }
  try {
    return detectRepo(repoPath)
  } catch (err) {
    log.error('detect failed', err)
    return { error: (err as Error).message }
  }
})
ipcMain.handle('repo:saveConfig', (_e, config: RepoConfig) => {
  const { repoPath } = getSettings()
  if (repoPath) saveConfig(repoPath, config)
})
ipcMain.handle('snapshot:get', () => currentSnapshot())
ipcMain.handle('snapshot:refresh', () => refresh())
ipcMain.handle('update:state', () => updateState())
ipcMain.handle('update:check', () => checkForUpdatesNow())
ipcMain.handle('update:install', () => installUpdateNow())
ipcMain.handle('shell:open', (_e, url: string) => {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url)
})

app.whenReady().then(() => {
  log.info(`Floodlight ${app.getVersion()} starting`)
  createWindow()
  startUpdater((s: UpdateState) => send('update', s))
})

app.on('window-all-closed', () => app.quit())
