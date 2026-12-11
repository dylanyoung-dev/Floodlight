import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { readPipelines } from './pipelines'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { createHash } from 'crypto'
import { basename, join } from 'path'
import type { Drift, GitInfo, MapLayout, ProjectConfig, RepoRef, Settings, Snapshot, UpdateState, WatchState } from '../shared/types'
import { emptyLayout } from '../shared/types'
import { getSettings, oldRepoPath, saveSettings } from './settings'
import { SCAN_VERSION, commitSource, drift, folderSource, scanProject } from './scan'
import { ensureCommit, findTarget } from './watch'
import { forgetCache, loadCache, saveCache } from './filecache'
import { detectRepo, gitInfo, mergeDetected } from './detect'
import * as projects from './projects'
import { checkForUpdatesNow, installUpdateNow, startUpdater, updateState } from './updater'
import { log } from './log'
import { McpServer } from './mcpServer'
import { claudeLinks, codeAddArgs, linkCode, linkDesktop, type McpEntry } from './claudeSetup'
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
  // Errors in the window go to main.log, so a crash can be traced afterwards.
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') log.error(`window: ${e.message}${e.sourceId ? ` (${e.sourceId.split('/').pop()}:${e.lineNumber})` : ''}`)
  })
  // The window's process died or hung (out of memory, a GPU fault): load it again rather than stay black.
  win.webContents.on('render-process-gone', (_e, d) => {
    log.error(`window: renderer gone (${d.reason}, exit ${d.exitCode}), reloading`)
    if (d.reason !== 'clean-exit') setTimeout(() => win?.webContents.reload(), 500)
  })
  win.on('unresponsive', () => log.warn('window: not responding'))
  win.on('closed', () => (win = null))
  // Back to the window after a while: see if the branch moved.
  win.on('focus', () => {
    if (!watch.checkedAt || Date.now() - watch.checkedAt > 15_000) void check()
  })
  // Links open in the browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  // Running from source, the dev server can still be starting (or not yet reachable) when the window
  // opens: try again for a while rather than leave a blank window.
  const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined
  if (devUrl) {
    let tries = 0
    win.webContents.on('did-fail-load', (_e, code, desc, url, mainFrame) => {
      if (!mainFrame || code === -3 || !url.startsWith(devUrl) || tries++ >= 40) return // -3: a load replaced by another
      log.warn(`window: dev server not answering (${desc}), trying again`)
      setTimeout(() => win && !win.isDestroyed() && void win.loadURL(devUrl), 500)
    })
  }
  if (devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  devTaskbar(win)
}

// Running from source (npm run dev), the window belongs to Electron's own electron.exe: the taskbar
// shows Electron's icon, and a pin relaunches bare Electron. Give the window its own app ID, Floodlight's
// icon, and a relaunch command that starts the dev app (scripts/dev-launch.cmd, in a minimised console).
const DEV_APP_ID = 'dev.dylanyoung.floodlight.dev'
function devTaskbar(w: BrowserWindow): void {
  if (app.isPackaged || process.platform !== 'win32') return
  const root = app.getAppPath()
  // Windows caches taskbar icons by file path, so the icon goes by a name that changes with its contents.
  let icon = join(root, 'build', 'icon.ico')
  try {
    const bytes = readFileSync(icon)
    const named = join(app.getPath('userData'), `dev-icon-${createHash('sha1').update(bytes).digest('hex').slice(0, 10)}.ico`)
    if (!existsSync(named)) writeFileSync(named, bytes)
    icon = named
  } catch {
    // the build folder's copy, then
  }
  w.setAppDetails({
    appId: DEV_APP_ID,
    appIconPath: icon,
    appIconIndex: 0,
    relaunchCommand: `"${process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe'}" /c start "Floodlight (dev)" /min "${join(root, 'scripts', 'dev-launch.cmd')}"`,
    relaunchDisplayName: 'Floodlight (dev)'
  })
}

// ---- projects ----
const active = (): ProjectConfig | null => {
  const id = getSettings().activeProject
  return id ? projects.getProject(id) : null
}

function currentSnapshot(): { snapshot: Snapshot | null; drift: Drift | null } {
  const p = active()
  const latest = p ? projects.latestSnapshot(p.id) : null
  if (!p || !latest) return { snapshot: null, drift: null }
  return { snapshot: latest, drift: drift(projects.previousSnapshot(p.id), latest) }
}

// ---- watching the branch ----
// Every minute, on focus, on switching project and on saving its configuration: ask for the tip of the
// project's branch, and read it only when it's a commit not read yet (or the configuration changed).
const CHECK_EVERY = 60_000
let watch: WatchState = { state: 'idle' }
let checking = false
let again = false
const setWatch = (w: WatchState): void => {
  watch = w
  send('watch', w)
}

async function check(): Promise<void> {
  if (checking) {
    again = true
    return
  }
  checking = true
  try {
    const p = active()
    if (!p) return setWatch({ state: 'idle' })
    const latest = projects.latestSnapshot(p.id)
    // A new configuration or a newer scanner counts as a change too.
    const configChanged = !latest || (p.savedAt ?? 0) > latest.takenAt || latest.version !== SCAN_VERSION
    setWatch({ ...watch, state: 'checking' })
    let target
    try {
      target = await findTarget(p)
    } catch (err) {
      // Not a git repo, or no branch to follow: read the folder, when the configuration changed.
      const error = (err as Error).message
      if (configChanged) read(p, () => folderSource(p.repos[0].path))
      return setWatch({ state: 'error', via: 'folder', error, checkedAt: Date.now(), sha: projects.latestSnapshot(p.id)?.sha })
    }
    const base = { branch: target.branch, via: target.via, note: target.note }
    if (configChanged || latest?.sha !== target.sha || latest?.via === 'folder') {
      setWatch({ ...base, state: 'reading', sha: latest?.sha })
      await ensureCommit(p, target)
      const t = Date.now()
      const cache = loadCache(projects.cachePath(p.id))
      const src = await commitSource(p.repos[0].path, target.sha, target.branch, target.via, cache)
      log.info(`read: ${src.added} of ${src.blobs.size} files from git, the rest from the local cache, in ${Date.now() - t} ms`)
      read(p, () => src)
      saveCache(projects.cachePath(p.id), cache, src.blobs, src.added)
    }
    setWatch({ ...base, state: 'idle', sha: target.sha, checkedAt: Date.now() })
  } catch (err) {
    log.error('watch: check failed', err)
    setWatch({ ...watch, state: 'error', error: (err as Error).message, checkedAt: Date.now() })
  } finally {
    checking = false
    if (again) {
      again = false
      void check()
    }
  }
}

function read(p: ProjectConfig, source: () => ReturnType<typeof folderSource>): void {
  const t = Date.now()
  const next = scanProject(p, source())
  const prev = projects.saveSnapshot(p.id, next)
  log.info(`scan: ${p.name} @ ${next.branch ?? '?'} ${next.commit ?? '?'} (${next.via}), ${next.surfaces.length} sections in ${Date.now() - t} ms`)
  send('snapshot', { snapshot: next, drift: drift(prev, next) })
}

function createProject(input: { name: string; repo: Omit<RepoRef, 'id'> }): ProjectConfig | { error: string } {
  const name = input.name.trim()
  if (!name) return { error: 'Give the project a name.' }
  const existing = projects.projectForPath(input.repo.path)
  if (existing) return { error: `${input.repo.path} is already the project "${existing.name}".` }
  try {
    const found = detectRepo(input.repo.path)
    const config = projects.saveProject({
      version: 2,
      id: projects.newProjectId(),
      name,
      repos: [{ id: 'main', ...input.repo, name: input.repo.name.trim() || name }],
      sections: found.sections,
      kindRules: found.kindRules,
      edges: [],
      createdAt: Date.now(),
      detectedAt: Date.now()
    })
    saveSettings({ activeProject: config.id })
    log.info(`project: created "${name}" for ${input.repo.path}, ${found.sections.length} sections found`)
    return config
  } catch (err) {
    return { error: (err as Error).message }
  }
}

function save(config: ProjectConfig): { ok: true; config: ProjectConfig } | { error: string } {
  const issues = projects.problems(config, config.id)
  if (issues.length) return { error: issues.join('\n') }
  const saved = projects.saveProject(projects.normalize(config))
  void check() // the configuration changed: read again
  return { ok: true, config: saved }
}

// ---- IPC ----
ipcMain.handle('settings:get', () => getSettings())
ipcMain.handle('settings:save', (_e, update: Partial<Settings>) => {
  const s = saveSettings(update)
  applyMcp()
  return s
})
ipcMain.handle('settings:openData', () => shell.openPath(app.getPath('userData')))

ipcMain.handle('projects:list', () => projects.listProjects())
ipcMain.handle('project:get', () => active())
ipcMain.handle('project:setActive', (_e, id: string) => {
  if (!projects.getProject(id)) return null
  saveSettings({ activeProject: id })
  void check()
  return projects.getProject(id)
})
ipcMain.handle('project:pickFolder', async () => {
  const res = await dialog.showOpenDialog(win!, { title: 'Choose the repo folder', properties: ['openDirectory'] })
  const path = res.filePaths[0]
  if (res.canceled || !path) return null
  const { isGitRepo, git } = gitInfo(path)
  const name = path.split(/[\\/]/).pop() ?? path
  return { path, name, isGitRepo, git: git as GitInfo, existingId: projects.projectForPath(path)?.id }
})
ipcMain.handle('project:create', (_e, input: { name: string; repo: Omit<RepoRef, 'id'> }) => {
  const r = createProject(input)
  if (!('error' in r)) void check()
  return r
})
ipcMain.handle('project:detect', () => {
  const p = active()
  if (!p) return { error: 'No project.' }
  try {
    const found = detectRepo(p.repos[0].path)
    // Kind rules: keep the person's, add Playwright projects that are new.
    const rules = [...p.kindRules, ...found.kindRules.filter((r) => !p.kindRules.some((k) => k.path === r.path))]
    return { ...p, sections: mergeDetected(p.sections, found.sections), kindRules: rules, detectedAt: Date.now() }
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('project:save', (_e, config: ProjectConfig) => save(config))
ipcMain.handle('project:saveJson', (_e, json: string) => {
  const p = active()
  if (!p) return { error: 'No project.' }
  let parsed: ProjectConfig
  try {
    parsed = JSON.parse(json)
  } catch (err) {
    return { error: `Not valid JSON: ${(err as Error).message}` }
  }
  const issues = projects.problems(parsed, p.id)
  return issues.length ? { error: issues.join('\n') } : save(parsed)
})
ipcMain.handle('layout:get', () => {
  const p = active()
  return p ? projects.getLayout(p.id) : emptyLayout()
})
ipcMain.handle('layout:save', (_e, layout: MapLayout) => {
  const p = active()
  if (p) projects.saveLayout(p.id, layout)
})
ipcMain.handle('project:delete', (_e, id: string) => {
  forgetCache(projects.cachePath(id))
  projects.deleteProject(id)
  if (getSettings().activeProject === id) saveSettings({ activeProject: projects.listProjects()[0]?.id ?? null })
  void check()
})
ipcMain.handle('project:openFile', () => {
  const p = active()
  if (p) void shell.openPath(projects.configPath(p.id))
})
ipcMain.handle('snapshot:get', () => currentSnapshot())
ipcMain.handle('schema:list', () => {
  const p = active()
  return p ? projects.listSchemas(p.id, p.sections.map((s) => s.id)) : []
})
ipcMain.handle('schema:get', (_e, node: string) => {
  const p = active()
  return p ? projects.getSchema(p.id, node) : null
})
ipcMain.handle('pipelines:get', () => {
  const p = active()
  return p ? readPipelines(p) : []
})
ipcMain.handle('watch:check', () => check())
ipcMain.handle('watch:state', () => watch)
ipcMain.handle('update:state', () => updateState())
ipcMain.handle('update:check', () => checkForUpdatesNow())
ipcMain.handle('update:install', () => installUpdateNow())
ipcMain.handle('shell:open', (_e, url: string) => {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url)
})

// ---- Claude, over MCP: the map's groups and nodes (see mcpServer.ts) ----
let mcp: McpServer | null = null
const mcpScript = (): string => (app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'mcp-bridge.cjs') : join(app.getAppPath(), 'resources', 'mcp-bridge.cjs'))
function applyMcp(): void {
  mcp ??= new McpServer(
    {
      version: app.getVersion(),
      project: () => active(),
      snapshot: () => {
        const p = active()
        return p ? projects.latestSnapshot(p.id) : null
      },
      layout: () => {
        const p = active()
        return p ? projects.getLayout(p.id) : emptyLayout()
      },
      // The same saves as the window's, then the window is told, so it shows the change at once.
      saveProject: (c) => {
        const r = save(c)
        if ('ok' in r) send('project', r.config)
        return r
      },
      saveLayout: (l) => {
        const p = active()
        if (!p) return
        projects.saveLayout(p.id, l)
        send('layout', l)
      },
      getSchema: (node) => {
        const p = active()
        return p ? projects.getSchema(p.id, node) : null
      },
      saveSchema: (node, schema) => {
        const p = active()
        if (!p) return
        projects.saveSchema(p.id, node, schema)
        send('schema', node)
      }
    },
    join(app.getPath('userData'), 'mcp.json')
  )
  if (!getSettings().mcp.enabled) mcp.stop()
  else if (!mcp.running) mcp.start().catch((err: Error) => log.warn(`mcp: could not start: ${err.message}`))
}
// How Claude starts Floodlight's bridge, and whether Claude Code and Claude Desktop have it. Never
// includes the token (that's in mcp.json, for the bridge).
const mcpEntry = (): McpEntry => ({ command: process.execPath, args: [mcpScript(), app.getPath('userData')], env: { ELECTRON_RUN_AS_NODE: '1' } })
const mcpInfo = (): unknown => {
  const entry = mcpEntry()
  const q = (s: string): string => (/[\s"]/.test(s) || s.includes('\\') ? `"${s}"` : s)
  return {
    enabled: getSettings().mcp.enabled,
    running: !!mcp?.running,
    links: claudeLinks(entry),
    codeCommand: ['claude', ...codeAddArgs(entry).map(q)].join(' '),
    desktopEntry: JSON.stringify({ floodlight: entry }, null, 2)
  }
}
ipcMain.handle('mcp:info', () => mcpInfo())
ipcMain.handle('mcp:link', async (_e, target: 'code' | 'desktop', remove?: boolean) => {
  const r = target === 'code' ? await linkCode(mcpEntry(), !!remove) : linkDesktop(mcpEntry(), !!remove)
  log.info(`mcp: ${remove ? 'removed from' : 'added to'} Claude ${target === 'code' ? 'Code' : 'Desktop'}${'error' in r ? ` failed: ${r.error}` : ''}`)
  return { ...(mcpInfo() as object), ...('error' in r ? { error: r.error } : {}) }
})
ipcMain.handle('mcp:openDesktopConfig', () => {
  const file = claudeLinks(mcpEntry()).desktopConfig
  if (file) void shell.openPath(existsSync(file) ? file : join(file, '..'))
})

if (!app.isPackaged && process.platform === 'win32') app.setAppUserModelId(DEV_APP_ID)

app.whenReady().then(() => {
  log.info(`Floodlight ${app.getVersion()} starting`)
  // 0.1.x mapped one repo from settings; move it into a project once.
  if (!getSettings().activeProject) {
    const old = oldRepoPath()
    const id = projects.migrateOldSetup(old)
    if (id) {
      saveSettings({ activeProject: id })
      log.info(`moved the 0.1.x repo setup into project ${id}`)
    } else if (old && existsSync(old)) {
      // A repo was chosen but never set up: make it a project, with what detection finds.
      const name = basename(old)
      const r = createProject({ name, repo: { name, path: old, git: gitInfo(old).git } })
      log.info('error' in r ? `couldn't make a project from ${old}: ${r.error}` : `made project ${r.id} from the 0.1.x repo ${old}`)
    }
  }
  createWindow()
  applyMcp()
  void check()
  setInterval(() => void check(), CHECK_EVERY)
  startUpdater((s: UpdateState) => send('update', s))
})

app.on('window-all-closed', () => app.quit())
app.on('will-quit', () => mcp?.stop())
