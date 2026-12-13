import { slug, type SavedFlow } from '../shared/flows'
import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, shell } from 'electron'
import { execFile, spawn } from 'child_process'
import { readPipelines, withNotes } from './pipelines'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { rm } from 'fs/promises'
import { createHash } from 'crypto'
import { dirname, isAbsolute, join } from 'path'
import type { Pipeline, SentryProjectRef, SentryStatus, Drift, GitInfo, Kind, MapLayout, ProjectConfig, ProjectSummary, RepoRef, Settings, Snapshot, Surface, UpdateState, WatchState, WorkspaceRef, WorkspaceState } from '../shared/types'
import { emptyLayout } from '../shared/types'
import { addressOf } from '../shared/deployments'
import { summaryOf } from '../shared/schema'
import { emptyBody, repoKey, STRUCTURE_FILE, type DeviceRepo, type Origin, type WorkspaceFile } from '../shared/workspace'
import { getSettings, oldRepoPath, saveSettings, setApiKey } from './settings'
import { connect, connectionStatus, getConnection, setConnection } from './connections'
import { ConnectPages } from './connectPage'
import { environmentsOf, withFirstEnvironment, forEnvironment, pickEnvironment, type Environment } from '../shared/environments'
import { listProjects, type SentryConnection } from './sentry'
import { shotImage, signIn, signOut, takeScreenshots } from './screenshots'
import { EXTENSIONS, type ScreenshotsNode } from '../shared/extensions'
import { enabledExtensions, keepLastGood, mergeExtensionData, mergeNodeExtensions, runServiceExtensions, withServices, type ServiceResults } from './extensions'
import { SCAN_VERSION, commitSource, drift, emptySource, folderSource, scanProject, type Source } from './scan'
import { ensureCommit, findTarget, run, type Target } from './watch'
import { loadCache, saveCache } from './filecache'
import { gitInfo } from './detect'
import * as projects from './projects'
import { Workspace } from './store'
import { branchOf, copyDirFor, fetchCommit, fileAt, latestCommit, listFiles, openStructurePr, setCacheRoot, structureAt, structureHistory, tipOf } from './repos'
import type { RepoInfo, WorkspaceInfo, WorkspaceOps } from './workspaceTools'
import { checkForUpdatesNow, installUpdateNow, startUpdater, updateState } from './updater'
import { log } from './log'
import { McpServer } from './mcpServer'
import { claudeLinks, codeAddArgs, linkCode, linkDesktop, type McpEntry } from './claudeSetup'
import appIcon from '../../resources/icon.png?asset'

// Pin the data folder so dev runs and an installed copy share settings and snapshots, whatever product
// name the installer uses. FLOODLIGHT_USER_DATA points a copy elsewhere (testing).
app.setPath('userData', process.env.FLOODLIGHT_USER_DATA || join(app.getPath('appData'), 'floodlight'))
// A copy on its own data (Claude's test copies) is marked, so it's never mistaken for the real one.
const TEST_COPY = !!process.env.FLOODLIGHT_USER_DATA
const TEST_COPY_CSS = `html::after { content: 'TEST COPY'; position: fixed; left: 50%; top: 0; transform: translateX(-50%); z-index: 2147483647; pointer-events: none; padding: 2px 10px; border-radius: 0 0 6px 6px; background: #f97316; color: #111; font: 700 11px system-ui; letter-spacing: .08em; } html::before { content: ''; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; box-shadow: inset 0 0 0 3px #f97316; }`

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
// Floodlight's own page for a plugin's secret when Claude asks (URL mode elicitation): connected straight
// into the encrypted store, then the window and services catch up.
const connectPages = new ConnectPages(connect, (id) => {
  void refreshServices(true)
  win?.webContents.send('connections-changed', id)
})
const send = (channel: string, ...args: unknown[]): void => win?.webContents.send(channel, ...args)

// The window buttons sit on the app's own top bar: transparent, so the bar's colour shows through.
// The theme (Settings → Appearance) sets Electron's own, so the window's prefers-color-scheme follows it
// ('system': the OS's); the window buttons and the background behind the page follow too.
const light = (): boolean => !nativeTheme.shouldUseDarkColors
const titleBarColors = (): Electron.TitleBarOverlay => ({ color: '#00000000', symbolColor: light() ? '#1A1A1A' : '#F2F2F0', height: 52 })
function applyTheme(): void {
  nativeTheme.themeSource = getSettings().theme
  windowColors()
}
function windowColors(): void {
  if (!win || win.isDestroyed()) return
  win.setBackgroundColor(light() ? '#F6F6F4' : '#0A0A0A')
  try {
    win.setTitleBarOverlay(titleBarColors())
  } catch {
    /* no overlay on this platform */
  }
}
nativeTheme.on('updated', () => windowColors()) // the OS changed (for 'system')

function createWindow(): void {
  nativeTheme.themeSource = getSettings().theme
  win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: light() ? '#F6F6F4' : '#0A0A0A',
    icon: appIcon,
    title: TEST_COPY ? 'Floodlight · TEST COPY' : 'Floodlight',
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
  if (TEST_COPY) {
    win.webContents.on('did-finish-load', () => void win?.webContents.insertCSS(TEST_COPY_CSS))
    win.on('page-title-updated', (e) => e.preventDefault()) // keep "TEST COPY" in the title
  }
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

// ---- the open workspace ----
// A workspace file (store.ts) holds the map; this device adds where each repo is cloned (settings) and
// its own live data, flows and pending changes (projects.ts). See shared/workspace.ts for the levels.
let ws: Workspace | null = null
let openError: { id: string; file: string; error: string } | null = null

// Where each of the workspace's repos is on this device (only folders that are there): a pinned repo is
// read from Floodlight's own copy, once it's been fetched here; any other from where the person cloned it.
function deviceRepos(): Record<string, DeviceRepo> {
  const clones = getSettings().clones
  return Object.fromEntries(
    (ws?.body.repos ?? []).flatMap((r) => {
      const path = r.pin ? copyDirFor(r.url, copiesRoot()) : clones[repoKey(r.url)]
      return path && existsSync(r.pin ? join(path, '.git') : path) ? [[r.id, { path }]] : []
    })
  )
}
const active = (): ProjectConfig | null => (ws ? ws.project(deviceRepos()) : null)
// The environment picked on this device, of the open workspace's (the top one when the pick isn't one of
// them). The code is the same in every environment, so reads are filed once (READS); what outside services
// report (errors, cost) is filed per environment, and the map shows the environment's own nodes and lines.
const environment = (): Environment => pickEnvironment(environmentsOf(active()?.environments), getSettings().environment)
const env = (): string => environment().id
const READS = 'default'

// Floodlight's own copies of repos mapped from their URL alone (pinned, read only): one per repo, holding
// the pinned commit, fetched on each device whose git can reach the repo. Gone when the repo leaves the
// workspace or is unpinned.
const copiesRoot = (): string => join(app.getPath('userData'), 'copies')
const isCopy = (path?: string): boolean => !!path && projects.samePath(dirname(path), copiesRoot())
// Deleted in the background, a few tries apart: a read may still have git working in it for a moment.
function dropCopy(path?: string, tries = 5): void {
  if (!isCopy(path)) return
  void rm(path!, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).then(
    () => log.info(`copy: removed ${path}`),
    (err) => {
      if (tries > 1) setTimeout(() => dropCopy(path, tries - 1), 3000)
      else log.warn(`copy: couldn't remove ${path}: ${(err as Error).message}`)
    }
  )
}
// Makes this device's copy of a pinned repo hold its commit. A device whose git can't reach the repo isn't
// asked again for a while (each read would otherwise try): the map shows without the code's live data.
const pinFailed = new Map<string, { at: number; error: string }>()
async function ensurePin(r: { url?: string; git: { remote?: string; branch?: string }; pin?: string }): Promise<string> {
  const url = r.url ?? r.git.remote ?? ''
  const key = `${url}@${r.pin}`
  const failed = pinFailed.get(key)
  if (failed && Date.now() - failed.at < 10 * 60_000) throw new Error(failed.error)
  const dir = copyDirFor(url, copiesRoot())
  try {
    await fetchCommit(url, r.pin!, r.git.branch, dir)
    pinFailed.delete(key)
    return dir
  } catch (err) {
    pinFailed.set(key, { at: Date.now(), error: (err as Error).message })
    throw err
  }
}

// Remembers where repos are cloned on this device (never in the workspace file).
function rememberClones(device: Record<string, DeviceRepo>): void {
  if (!ws) return
  const clones = { ...getSettings().clones }
  let changed = false
  for (const [id, d] of Object.entries(device)) {
    const r = ws.body.repos.find((x) => x.id === id)
    if (r && d.path && !r.pin && !isCopy(d.path) && clones[repoKey(r.url)] !== d.path) (clones[repoKey(r.url)] = d.path), (changed = true)
  }
  if (changed) saveSettings({ clones })
}

let tellTimer: NodeJS.Timeout | null = null
function onWorkspaceChanged(): void {
  if (tellTimer) clearTimeout(tellTimer)
  tellTimer = setTimeout(() => {
    tellTimer = null
    const p = active()
    if (p) send('project', p)
    if (ws) send('layout', ws.body.layout)
    send('schema', '*')
    void check()
  }, 60)
}
const workspaceState = (): WorkspaceState | null => {
  if (ws) return ws.state()
  if (openError) return { id: openError.id, file: openError.file, version: 0, savedAt: 0, savedBy: '', unsaved: false, missing: true, history: [] }
  return null
}

function openActive(): void {
  ws?.close()
  ws = null
  openError = null
  const s = getSettings()
  const ref = s.workspaces.find((w) => w.id === s.activeProject) ?? s.workspaces[0]
  if (ref) {
    if (s.activeProject !== ref.id) saveSettings({ activeProject: ref.id })
    try {
      ws = new Workspace(ref.file, projects.dir(ref.id), () => getSettings().device)
      ws.on('changed', onWorkspaceChanged)
      ws.on('state', () => send('workspace', workspaceState()))
      if (ws.body.name !== ref.name) saveSettings({ workspaces: getSettings().workspaces.map((w) => (w.id === ref.id ? { ...w, name: ws!.body.name } : w)) })
    } catch (err) {
      openError = { id: ref.id, file: ref.file, error: existsSync(ref.file) ? (err as Error).message : `The workspace file isn't at ${ref.file} (moved, or not synced to this device yet).` }
      log.warn(`workspace: ${openError.error}`)
    }
  }
  send('workspace', workspaceState())
}

const safeName = (name: string): string => name.replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'Workspace'
const defaultFile = (name: string): string => join(app.getPath('documents'), 'Floodlight', `${safeName(name)}.floodlight.json`)

function addWorkspaceRef(ref: WorkspaceRef, open = true): void {
  const s = getSettings()
  saveSettings({ workspaces: [...s.workspaces.filter((w) => w.id !== ref.id), ref].sort((a, b) => a.name.localeCompare(b.name)), ...(open ? { activeProject: ref.id } : {}) })
  if (open) openActive()
}

function createWorkspace(name: string, file?: string): { id: string; file: string } {
  const f = file || defaultFile(name)
  if (!isAbsolute(f)) throw new Error(`Give the workspace file's full path (${f} isn't one).`)
  const id = projects.newProjectId()
  Workspace.create(f, projects.dir(id), id, emptyBody(name.trim()), getSettings().device)
  addWorkspaceRef({ id, name: name.trim(), file: f })
  log.info(`workspace: created "${name}" at ${f}`)
  return { id, file: f }
}
function openWorkspaceFile(file: string): WorkspaceRef {
  const { id, name } = Workspace.peek(file)
  const ref = { id, name, file }
  addWorkspaceRef(ref)
  return ref
}

// Moves projects from before workspaces into workspace files, once. migrate.json in the data folder can
// say where each goes ({ "<project id>": { "file": "...", "name": "..." } }); else Documents\Floodlight.
function moveOldProjects(): void {
  const planFile = join(app.getPath('userData'), 'migrate.json')
  let plan: Record<string, { file?: string; name?: string }> = {}
  try {
    if (existsSync(planFile)) plan = JSON.parse(readFileSync(planFile, 'utf8'))
  } catch (err) {
    log.warn(`migrate.json: ${(err as Error).message}`)
  }
  for (const c of projects.oldProjects()) {
    const to = plan[c.id] ?? {}
    const file = to.file || defaultFile(to.name || c.name)
    try {
      const { clones } = projects.moveIntoWorkspace(c.id, file, to.name, getSettings().device)
      const s = getSettings()
      saveSettings({ clones: { ...s.clones, ...clones } })
      addWorkspaceRef({ id: c.id, name: to.name || c.name, file }, false)
      log.info(`workspace: moved project ${c.id} (${c.name}) into ${file}`)
    } catch (err) {
      log.error(`workspace: couldn't move project ${c.id} into ${file}`, err)
    }
  }
  if (existsSync(planFile)) rmSync(planFile, { force: true })
}

// A save of the composed project, from the window or from Claude, routed to the levels.
function applyProject(config: ProjectConfig, origin: Origin): { ok: true; config: ProjectConfig } | { error: string } {
  if (!ws) return { error: 'No workspace is open.' }
  const issues = projects.problems(config, config.id)
  if (issues.length) return { error: issues.join('\n') }
  rememberClones(ws.apply(projects.normalize(withFirstEnvironment(active(), config)), origin))
  void refreshServices() // runs when a link to an outside service, or which extensions are on, changed
  return { ok: true, config: active()! }
}

function currentSnapshot(): { snapshot: Snapshot | null; drift: Drift | null } {
  const p = active()
  const latest = p ? projects.latestSnapshot(p.id, READS) : null
  if (!p || !latest) return { snapshot: null, drift: null }
  const r = servicesFor(p)
  if (!r || r.sig !== serviceSig(p)) void refreshServices()
  return { snapshot: shown(p, latest, r?.results), drift: drift(projects.previousSnapshot(p.id, READS), latest) }
}
// A read as the window shows it: the picked environment's nodes and lines, with its services' numbers.
function shown(p: ProjectConfig, read: Snapshot, results: ServiceResults | undefined): Snapshot {
  return withShots(p, withServices(forEnvironment(read, p, env()), results))
}

// ---- screenshots (on demand) ----
// Taken when asked, page by page, at each web app's address in the picked environment; kept on this
// device by environment and laid over the read like the services' numbers.
type ShotsState = { nodes: Record<string, ScreenshotsNode>; at: number }
const shotsOn = (p: ProjectConfig): boolean => enabledExtensions(p.extensions?.off, p.extensions?.on).has('screenshots')
function withShots(p: ProjectConfig, snap: Snapshot): Snapshot {
  if (!shotsOn(p)) return snap
  const s = projects.latestShots<ShotsState>(p.id, env())
  return {
    ...snap,
    surfaces: snap.surfaces.map((x) => {
      const ext = s?.nodes[x.id] ? { ...x.ext, screenshots: s.nodes[x.id] } : x.ext
      // A web app with no address in this environment: it says so where its screenshots would be.
      const hasPages = x.ext?.pages?.pages.some((pg) => pg.kind === 'page')
      const at = environment()
      if (hasPages && !addressOf(p, p.sections.find((c) => c.id === x.id), at.id)) return { ...x, ext: { ...ext, needs: { ...ext?.needs, screenshots: `No address for ${at.name}` } } }
      return ext === x.ext ? x : { ...x, ext }
    }),
    ext: { ...(snap.ext ?? { ran: [] }), ran: [...new Set([...(snap.ext?.ran ?? []), 'screenshots' as const])], ...(s ? { screenshots: { environment: env(), at: s.at } } : {}) }
  }
}
const shooting = new Set<string>()
// A web app's pages, now. Returns what was taken, or why nothing was.
async function screenshotNode(node: string): Promise<{ node: string; taken: number; failed: { route: string; error: string }[] } | { error: string }> {
  const p = active()
  if (!p) return { error: 'No workspace is open.' }
  if (!shotsOn(p)) return { error: 'Screenshots is off for this workspace: turn it on in its configuration (Extensions).' }
  const c = p.sections.find((x) => x.id === node)
  if (!c) return { error: `No node "${node}".` }
  const at = environment()
  const base = addressOf(p, c, at.id)?.url
  if (!base) return { error: `${c.name} has no address in ${at.name} yet: give it or its deployment one in its pane, or set_node_url / set_deployments.` }
  const surface = currentSnapshot().snapshot?.surfaces.find((s) => s.id === node)
  const pages = surface?.ext?.pages?.pages ?? []
  if (!pages.some((x) => x.kind === 'page')) return { error: `No pages found in ${c.name}'s code.` }
  if (shooting.has(node)) return { error: `${c.name}'s screenshots are being taken already.` }
  shooting.add(node)
  try {
    const result = await takeScreenshots(base, pages, projects.shotsDir(p.id, at.id), (done, of) => send('shots-progress', { node, done, of }))
    const was = projects.latestShots<ShotsState>(p.id, at.id) ?? { nodes: {}, at: 0 }
    projects.saveShots(p.id, at.id, { nodes: { ...was.nodes, [node]: result }, at: Date.now() })
    send('snapshot', currentSnapshot())
    const failed = result.shots.filter((s) => s.error).map((s) => ({ route: s.route, error: s.error! }))
    return { node, taken: result.shots.length - failed.length, failed }
  } finally {
    shooting.delete(node)
    send('shots-progress', { node, done: 0, of: 0 })
  }
}
ipcMain.handle('screenshots:take', (_e, node: string) => screenshotNode(node))
ipcMain.handle('screenshots:image', (_e, key: string) => {
  const p = active()
  return p ? shotImage(projects.shotsDir(p.id, env()), key) : null
})
ipcMain.handle('screenshots:signIn', async (_e, node: string) => {
  const p = active()
  const base = p && addressOf(p, p.sections.find((x) => x.id === node), env())?.url
  if (base) await signIn(base, win ?? undefined)
})
ipcMain.handle('screenshots:signOut', () => signOut())

// What the extensions that read outside services found (cost, performance, errors), by workspace: kept
// in memory and on disk, and laid over the read shown. Refreshed after each read (at most every few
// minutes), every quarter of an hour, and at once when what they depend on changes: which are on, the
// nodes' links to the services, or this device's connections.
type ServiceState = { sig: string; results: ServiceResults }
const services = new Map<string, ServiceState>()
let refreshing: Promise<void> | null = null
const SERVICE_EVERY = 15 * 60_000
const SERVICE_AT_MOST = 3 * 60_000
const serviceSig = (p: ProjectConfig): string =>
  JSON.stringify([p.extensions?.on ?? [], p.sections.filter((c) => c.resources?.length || c.notIn?.length).map((c) => [c.id, c.resources, c.notIn]), getConnection('sentry')?.org ?? null, environment()])
const servicesFor = (p: ProjectConfig): ServiceState | undefined => {
  const key = `${p.id}/${env()}`
  if (!services.has(key)) {
    const saved = projects.latestServices<ServiceState>(p.id, env())
    if (saved) services.set(key, saved)
  }
  return services.get(key)
}
const credential = async (key: string): Promise<string | undefined> => {
  const c = getConnection(key)
  return c ? JSON.stringify(c) : undefined
}
// force: now, even when the last refresh was moments ago (a connection or a link just changed).
async function refreshServices(force = false): Promise<void> {
  if (refreshing) return refreshing
  const p = active()
  const was = p ? servicesFor(p) : undefined
  if (!force && p && was && was.sig === serviceSig(p) && Date.now() - was.results.at < SERVICE_AT_MOST) return
  refreshing = (async () => {
    const latest = p ? projects.latestSnapshot(p.id, READS) : null
    if (!p || !latest) return
    const at = environment()
    const fresh = await runServiceExtensions(p, forEnvironment(latest, p, at.id), credential, at)
    const next: ServiceState = { sig: serviceSig(p), results: keepLastGood(fresh, was?.results, enabledExtensions(p.extensions?.off, p.extensions?.on)) }
    if (at.id !== env()) return // switched while it ran: the new one refreshes itself
    services.set(`${p.id}/${at.id}`, next)
    projects.saveServices(p.id, at.id, next)
    send('snapshot', currentSnapshot())
  })()
    .catch((err) => log.error('services: refresh failed', err))
    .finally(() => (refreshing = null))
  return refreshing
}
setInterval(() => void refreshServices(), SERVICE_EVERY)

// ---- live data: reading the code ----
// Every minute, on focus, on switching workspace and when the structure changes: watched repos' structure
// files are read at their branch's tip, then each repo cloned on this device is read at its branch's tip
// (tests, coverage) when it's a commit not read yet, or the structure changed. A repo that isn't cloned
// here shows its structure with no counts. Live data never changes a structure or workspace version.
const CHECK_EVERY = 60_000
let watch: WatchState = { state: 'idle' }
let checking = false
let again = false
const setWatch = (w: WatchState): void => {
  watch = w
  send('watch', w)
}
const signature = (p: ProjectConfig): string =>
  createHash('sha1')
    .update(JSON.stringify({ s: p.sections, k: p.kindRules, e: p.edges, x: [p.extensions?.off ?? [], p.extensions?.on ?? []], r: p.repos.map((r) => [r.id, r.path, r.git.branch]) }))
    .digest('hex')

async function check(): Promise<void> {
  if (checking) {
    again = true
    return
  }
  checking = true
  try {
    if (!ws || !active()) return setWatch({ state: 'idle' })
    setWatch({ ...watch, state: 'checking' })
    const notes: string[] = []
    for (const r of active()!.repos.filter((x) => x.mode === 'watched')) {
      if (ws.viewing[r.id]) continue
      try {
        const sha = await tipOf(r, await branchOf(r))
        ws.setWatched(r.id, await structureAt(r, sha))
      } catch (err) {
        notes.push(`${r.name}'s structure file: ${(err as Error).message}`)
      }
    }
    const p = active()!
    const latest = projects.latestSnapshot(p.id, READS)
    const targets: { repo: RepoRef; target?: Target }[] = []
    for (const r of p.repos) {
      if (r.pin) {
        try {
          const path = await ensurePin(r)
          targets.push({ repo: { ...r, path, available: true }, target: { sha: r.pin, branch: r.git.branch ?? '', via: 'remote' } })
        } catch (err) {
          notes.push(`${r.name}: ${(err as Error).message}`)
          targets.push({ repo: r })
        }
        continue
      }
      if (!r.available) {
        notes.push(`${r.name} isn't cloned on this device`)
        targets.push({ repo: r })
        continue
      }
      try {
        targets.push({ repo: r, target: await findTarget({ ...p, repos: [r] }) })
      } catch (err) {
        notes.push(`${r.name}: ${(err as Error).message}`)
        targets.push({ repo: r })
      }
    }
    const shas = Object.fromEntries(targets.map((t) => [t.repo.id, t.target?.sha ?? (t.repo.available ? 'folder' : 'none')]))
    const sig = signature(p)
    const first = targets.find((t) => t.target)?.target
    const base = { branch: first?.branch, via: first?.via ?? (p.repos.some((r) => r.available) ? ('folder' as const) : ('none' as const)), note: notes.join('; ') || undefined }
    if (!latest || latest.version !== SCAN_VERSION || latest.configSig !== sig || JSON.stringify(latest.repoShas ?? {}) !== JSON.stringify(shas)) {
      setWatch({ ...base, state: 'reading', sha: latest?.sha })
      const t0 = Date.now()
      const cache = loadCache(projects.cachePath(p.id))
      const keep = new Set<string>()
      let added = 0
      const parts: Snapshot[] = []
      for (const t of targets) {
        const sub = { ...p, repos: [t.repo] }
        let src: Source = emptySource()
        try {
          if (t.target) {
            await ensureCommit(sub, t.target)
            const cs = await commitSource(t.repo.path, t.target.sha, t.target.branch, t.target.via, cache)
            cs.blobs.forEach((b) => keep.add(b))
            added += cs.added
            src = cs
          } else if (t.repo.available) src = folderSource(t.repo.path)
        } catch (err) {
          notes.push(`${t.repo.name}: ${(err as Error).message}`)
        }
        parts.push(scanProject(sub, src))
      }
      if (keep.size) saveCache(projects.cachePath(p.id), cache, keep, added)
      const next = mergeSnapshots(p, parts, sig, shas)
      const prev = projects.saveSnapshot(p.id, READS, next)
      log.info(`read: ${p.name}, ${p.repos.length} repo(s), ${next.surfaces.length} sections in ${Date.now() - t0} ms`)
      send('snapshot', { snapshot: shown(p, next, servicesFor(p)?.results), drift: drift(prev, next) })
      void refreshServices()
    }
    setWatch({ ...base, note: notes.join('; ') || undefined, state: 'idle', sha: first?.sha, checkedAt: Date.now() })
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

// One read per repo, as one: sections, what's inside them, and each extension's data and findings; the lines are the
// workspace's (between repos too) and the ones Floodlight draws from each repo's tests.
function mergeSnapshots(p: ProjectConfig, parts: Snapshot[], sig: string, shas: Record<string, string>): Snapshot {
  const surfaces: Surface[] = []
  let other: Surface | undefined
  for (const s of parts.flatMap((x) => x.surfaces)) {
    if (s.id !== '_other') surfaces.push(s)
    else if (!other) other = s
    else other = { ...other, ext: mergeNodeExtensions(other.ext ?? {}, s.ext ?? {}) }
  }
  if (other) surfaces.push(other)
  const ids = new Set(surfaces.map((s) => s.id))
  const first = parts.find((x) => x.via !== 'none') ?? parts[0]
  return {
    project: p.id,
    repo: p.name,
    repoPath: first?.repoPath ?? '',
    ...(first?.branch ? { branch: first.branch } : {}),
    ...(first?.commit ? { commit: first.commit, sha: first.sha } : {}),
    via: first?.via ?? 'none',
    version: SCAN_VERSION,
    takenAt: Date.now(),
    surfaces,
    children: Object.assign({}, ...parts.map((x) => x.children ?? {})),
    edges: [...p.edges.filter((e) => ids.has(e.from) && ids.has(e.to)), ...parts.flatMap((x) => x.edges.filter((e) => e.auto))],
    ext: mergeExtensionData(parts.map((x) => x.ext)),
    findings: parts.flatMap((x) => x.findings ?? []),
    configSig: sig,
    repoShas: shas
  }
}

// ---- workspace operations (the window and Claude share them) ----
const freeRepoId = (name: string, taken: Set<string>): string => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'repo'
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
  return id
}
function repoInfo(id: string): RepoInfo {
  const r = workspaceInfo().repos.find((x) => x.id === id)
  if (!r) throw new Error(`No repo "${id}".`)
  return r
}
function workspaceInfo(): WorkspaceInfo {
  const s = getSettings()
  const p = active()
  const st = ws?.state()
  return {
    workspace: ws && p && st ? { id: p.id, name: p.name, file: ws.file, version: st.version, unsaved: st.unsaved } : null,
    repos: (p?.repos ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      url: r.url ?? r.git.remote ?? '',
      ...(r.git.branch ? { branch: r.git.branch } : {}),
      mode: r.mode ?? 'readonly',
      ...(r.file ? { file: r.file } : {}),
      clonedHere: r.available ? r.path : null,
      ...(r.pin ? { pin: r.pin, copy: r.available } : {}),
      ...(r.commit ? { mappedFrom: r.commit } : {}),
      mapped: !!r.mapped,
      nodes: p!.sections.filter((x) => x.repo === r.id && x.source === 'detected').length,
      ...(ws!.pendingRepos().includes(r.id) ? { pendingChange: true } : {})
    })),
    environments: ws?.body.environments ?? [],
    device: s.device,
    knownWorkspaces: s.workspaces
  }
}
// A repo read from its URL alone: pinned to its branch's latest commit, which is fetched here now.
async function pinLatest(id: string): Promise<RepoInfo & { commit: string }> {
  const r = active()?.repos.find((x) => x.id === id)
  if (!r) throw new Error(`No repo "${id}".`)
  const { sha } = await latestCommit(r.url ?? r.git.remote ?? '', r.git.branch)
  await ensurePin({ ...r, pin: sha })
  wsOps.setRepository(id, { pin: sha })
  ws?.save(`Read ${r.name} at ${sha.slice(0, 7)}`)
  return { ...repoInfo(id), commit: sha }
}
// A repo's code on this device and the commit to read it at: a pinned repo's copy (fetched if it isn't
// yet), or the person's clone at the commit last read.
async function codeOf(ref: string): Promise<{ dir: string; sha: string; repo: RepoRef }> {
  const p = active()
  const r = p?.repos.find((x) => x.id === ref || x.url === ref)
  if (!p || !r) throw new Error(`No repo "${ref}" in the workspace. Repos: ${p?.repos.map((x) => x.id).join(', ') || 'none'}.`)
  if (r.pin) return { dir: await ensurePin(r), sha: r.pin, repo: r }
  if (!r.available) throw new Error(`${r.name} has no code on this device: it isn't cloned here and isn't pinned (add it from its URL alone to have Floodlight fetch it).`)
  const read = projects.latestSnapshot(p.id, READS)?.repoShas?.[r.id]
  const sha = read && /^[0-9a-f]{40}$/.test(read) ? read : await run(r.path, ['rev-parse', 'HEAD'])
  return { dir: r.path, sha, repo: r }
}
// Reads now (when anything changed since the last read) and waits for it: what a tool returns is current.
async function readNow(): Promise<Snapshot | null> {
  await check()
  while (checking) await new Promise((r) => setTimeout(r, 150))
  const p = active()
  return p ? projects.latestSnapshot(p.id, READS) : null
}

const wsOps: WorkspaceOps = {
  info: workspaceInfo,
  createWorkspace,
  addRepository: (r) => {
    const p = active()
    if (!p) throw new Error('No workspace is open.')
    const name = r.name || r.url.replace(/\.git$/, '').split(/[/:\\]/).pop() || 'repo'
    const id = freeRepoId(name, new Set(p.repos.map((x) => x.id)))
    const res = applyProject({ ...p, repos: [...p.repos, { id, name, path: r.clonePath ?? '', git: { remote: r.url, ...(r.branch ? { branch: r.branch } : {}) }, url: r.url, mode: r.pin ? 'readonly' : r.mode, ...(r.pin ? { pin: r.pin } : {}) }] }, 'app')
    if ('error' in res) throw new Error(res.error)
    ws!.save(`Added the repo ${name}`)
    return repoInfo(id)
  },
  setRepository: (id, patch) => {
    const p = active()
    const r = p?.repos.find((x) => x.id === id)
    if (!p || !r) throw new Error(`No repo "${id}".`)
    if (patch.pin === null && r.pin) dropCopy(copyDirFor(r.url ?? r.git.remote ?? '', copiesRoot()))
    if (patch.clonePath !== undefined) {
      const clones = { ...getSettings().clones }
      if (patch.clonePath) clones[repoKey(r.url ?? r.git.remote ?? '')] = patch.clonePath
      else delete clones[repoKey(r.url ?? r.git.remote ?? '')]
      saveSettings({ clones })
    }
    const next: RepoRef = {
      ...r,
      ...(patch.name ? { name: patch.name } : {}),
      ...(patch.mode ? { mode: patch.mode } : {}),
      path: patch.clonePath === undefined ? r.path : (patch.clonePath ?? ''),
      ...(patch.pin !== undefined ? { pin: patch.pin ?? undefined, ...(patch.pin ? { mode: 'readonly' as const } : {}) } : {}),
      git: { ...r.git, ...(patch.branch !== undefined ? { branch: patch.branch ?? undefined } : {}) }
    }
    const res = applyProject({ ...p, repos: p.repos.map((x) => (x.id === id ? next : x)) }, 'app')
    if ('error' in res) throw new Error(res.error)
    onWorkspaceChanged()
    return repoInfo(id)
  },
  recordRead: (repo, commit) => ws?.recordRead(repo, commit),
  latestCommit,
  pinLatest,
  codeOf: async (ref) => {
    const { dir, sha, repo } = await codeOf(ref)
    return { dir, sha, repo: repo.id }
  },
  readNow,
  saveChanges: (note) => (ws ? ws.save(note) : { unchanged: true }),
  openPullRequest: async (repo, title, body) => {
    const r = active()?.repos.find((x) => x.id === repo)
    const s = ws?.pendingStructure(repo)
    if (!r || !s) throw new Error(`No changes to ${repo}'s structure on this device.`)
    const url = await openStructurePr(r, s, title ?? `Floodlight: update ${r.name}'s architecture map`, body ?? `Updates \`${r.file ?? STRUCTURE_FILE}\`, the structure Floodlight maps ${r.name} with (${s.nodes.length} nodes, ${s.lines.length} lines). Made with Floodlight.`)
    log.info(`structure: opened ${url} for ${r.name}`)
    return url
  }
}

// ---- handing off to Claude ----
// The prompt for a mapping task: plain words that work in any Claude with Floodlight's MCP server.
function handoffPrompt(task: 'onboard' | 'add_repository' | 'refresh', repo?: string): string {
  const r = repo ? workspaceInfo().repos.find((x) => x.id === repo || x.url === repo) : undefined
  const what = r ? `${r.name} (${r.url})` : repo
  if (task === 'onboard') return 'Use the floodlight MCP server: call get_guidance with task "onboard", then follow it to map every repository in the open Floodlight workspace and the lines between them. Save with save_changes after each repository.'
  if (task === 'refresh') return `Use the floodlight MCP server: call get_guidance with task "refresh" and repo "${r?.id ?? repo}", then follow it to map ${what} again from its latest code into a new snapshot. Save with save_changes when done.`
  return `Use the floodlight MCP server: call get_guidance with task "add_repository" and repo "${r?.id ?? repo}", then follow it to map ${what} into the open Floodlight workspace and link it to what's already on the map. Save with save_changes when done.`
}
// Starts Claude Code in a new terminal with the prompt, in the repo's folder when it's cloned here.
function launchClaude(prompt: string, cwd: string): Promise<{ launched: boolean; error?: string }> {
  return new Promise((resolve) => {
    execFile(process.platform === 'win32' ? 'where' : 'which', ['claude'], { windowsHide: true }, (err) => {
      if (err) return resolve({ launched: false, error: "Claude Code isn't installed on this device (claude isn't on the PATH). Copy the prompt into Claude instead." })
      try {
        if (process.platform === 'win32') {
          const bat = join(app.getPath('temp'), `floodlight-claude-${Date.now()}.cmd`)
          const arg = prompt.replace(/\r?\n/g, ' ').replace(/"/g, "'").replace(/%/g, '%%').replace(/([&|<>^])/g, '^$1')
          writeFileSync(bat, `@echo off\r\ncd /d "${cwd}"\r\nclaude "${arg}"\r\n`)
          spawn('cmd.exe', ['/c', `start "Floodlight - Claude" cmd.exe /k "${bat}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).unref()
        } else if (process.platform === 'darwin') {
          const cmd = `cd ${JSON.stringify(cwd)} && claude ${JSON.stringify(prompt)}`
          spawn('osascript', ['-e', `tell application "Terminal" to do script ${JSON.stringify(cmd)}`, '-e', 'tell application "Terminal" to activate'], { detached: true, stdio: 'ignore' }).unref()
        } else spawn('x-terminal-emulator', ['-e', 'claude', prompt], { cwd, detached: true, stdio: 'ignore' }).unref()
        resolve({ launched: true })
      } catch (e) {
        resolve({ launched: false, error: (e as Error).message })
      }
    })
  })
}

// ---- IPC ----
ipcMain.handle('settings:get', () => getSettings())
ipcMain.handle('settings:save', (_e, update: Partial<Settings>) => {
  const { workspaces: _w, clones: _c, apiKey: _k, ...rest } = update
  const s = saveSettings(rest)
  applyMcp()
  if (update.theme) applyTheme()
  if (update.environment) send('snapshot', currentSnapshot()) // its nodes now, and its services' numbers (refreshed if old)
  return s
})
ipcMain.handle('settings:openData', () => shell.openPath(app.getPath('userData')))

// ---- connections to outside services (this device only) ----
// The window learns whether Sentry is connected and to which organization, never the token.
const sentryStatus = (): SentryStatus => {
  const c = getConnection('sentry')
  return c ? { connected: true, org: c.org, url: c.url } : { connected: false }
}
ipcMain.handle('sentry:status', () => sentryStatus())
// Any plugin's connection, from the fields it declares: checked against the service before it's kept.
ipcMain.handle('connection:status', (_e, id: string) => connectionStatus(id))
ipcMain.handle('connection:connect', async (_e, id: string, values: Record<string, string>) => {
  const r = await connect(id, values)
  if (!('error' in r)) void refreshServices(true)
  return r
})
ipcMain.handle('connection:disconnect', (_e, id: string) => {
  setConnection(id, null)
  void refreshServices(true)
  return connectionStatus(id)
})
ipcMain.handle('sentry:projects', async (): Promise<SentryProjectRef[] | { error: string }> => {
  const c = getConnection('sentry') as SentryConnection | null
  if (!c) return { error: 'Sentry isn\'t connected on this device.' }
  try {
    return (await listProjects(c)).map(({ slug, name, platform }) => ({ slug, name, ...(platform ? { platform } : {}) }))
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('services:refresh', () => refreshServices(true))
ipcMain.handle('settings:setApiKey', (_e, key: string | null) => {
  setApiKey(key?.trim() || null)
  return getSettings()
})

// The workspaces this device knows, with what's in each: from this device's last read, else from the file.
function workspaceStats(w: WorkspaceRef): ProjectSummary['stats'] {
  const snap = projects.latestSnapshot(w.id, READS)
  let file: Partial<WorkspaceFile> = {}
  try {
    file = JSON.parse(readFileSync(w.file, 'utf8'))
  } catch {
    /* not on this device: counts from the last read only */
  }
  const repos = file.repos?.length ?? 0
  if (snap) return { nodes: snap.surfaces.length, repos, lines: snap.edges.length, savedAt: file.savedAt }
  const nodes = Object.values(file.snapshots ?? {}).reduce((n, s) => n + (s.nodes?.length ?? 0), 0) + (file.added?.nodes?.length ?? 0) - (file.removed?.nodes?.length ?? 0)
  const lines = Object.values(file.snapshots ?? {}).reduce((n, s) => n + (s.lines?.length ?? 0), 0) + (file.links?.length ?? 0)
  return { nodes: Math.max(0, nodes), repos, lines, savedAt: file.savedAt }
}
const workspaceList = (): ProjectSummary[] =>
  getSettings().workspaces.map((w) => (existsSync(w.file) ? { id: w.id, name: w.name, path: w.file, ...(w.favorite ? { favorite: true } : {}), stats: workspaceStats(w) } : { id: w.id, name: w.name, path: w.file, ...(w.favorite ? { favorite: true } : {}), missing: true }))
ipcMain.handle('projects:list', () => workspaceList())
const MAX_FAVORITES = 5
ipcMain.handle('workspace:favorite', (_e, id: string, on: boolean) => {
  const ws = getSettings().workspaces
  if (on && !ws.find((w) => w.id === id)?.favorite && ws.filter((w) => w.favorite).length >= MAX_FAVORITES) return { error: `Up to ${MAX_FAVORITES} favorites: unstar one first.` }
  saveSettings({ workspaces: ws.map((w) => (w.id === id ? { ...w, favorite: on || undefined } : w)) })
  return workspaceList()
})
ipcMain.handle('project:get', () => active())
ipcMain.handle('project:setActive', (_e, id: string) => {
  if (!getSettings().workspaces.some((w) => w.id === id)) return null
  saveSettings({ activeProject: id })
  openActive()
  void check()
  return active()
})
ipcMain.handle('project:pickFolder', async () => {
  const res = await dialog.showOpenDialog(win!, { title: 'Where is the repo cloned on this device?', properties: ['openDirectory'] })
  const path = res.filePaths[0]
  if (res.canceled || !path) return null
  const { isGitRepo, git } = gitInfo(path)
  const name = path.split(/[\\/]/).pop() ?? path
  return { path, name, isGitRepo, git: git as GitInfo }
})
ipcMain.handle('project:save', (_e, config: ProjectConfig) => applyProject(config, 'app'))
ipcMain.handle('project:saveJson', (_e, json: string) => {
  let parsed: ProjectConfig
  try {
    parsed = JSON.parse(json)
  } catch (err) {
    return { error: `Not valid JSON: ${(err as Error).message}` }
  }
  return applyProject(parsed, 'app')
})
ipcMain.handle('layout:get', () => ws?.body.layout ?? emptyLayout())
ipcMain.handle('layout:save', (_e, layout: MapLayout) => ws?.setLayout(layout, 'app'))
// Forgets a workspace on this device: its file stays where it is.
// Delete: Floodlight forgets the workspace on this device; its file stays. Destroy: that, and the file
// is deleted too (for everyone who opens it from there).
function forgetWorkspace(id: string): WorkspaceRef | undefined {
  const s = getSettings()
  const ref = s.workspaces.find((w) => w.id === id)
  saveSettings({ workspaces: s.workspaces.filter((w) => w.id !== id), ...(s.activeProject === id ? { activeProject: null } : {}) })
  if (s.activeProject === id) openActive()
  void check()
  return ref
}
ipcMain.handle('project:delete', (_e, id: string) => void forgetWorkspace(id))
ipcMain.handle('workspace:destroy', (_e, id: string) => {
  const ref = forgetWorkspace(id)
  if (!ref) return { error: 'Floodlight doesn’t know that workspace.' }
  if (!existsSync(ref.file)) return { ok: true, note: 'Removed. Its file was already gone.' }
  try {
    rmSync(ref.file, { force: true, maxRetries: 3, retryDelay: 200 })
    log.info(`workspace: destroyed ${ref.id} (${ref.name}), deleted ${ref.file}`)
    return { ok: true }
  } catch (err) {
    return { ok: true, error: `Removed from Floodlight, but its file couldn't be deleted (${(err as Error).message}). It's at ${ref.file}.` }
  }
})
ipcMain.handle('project:openFile', () => ws && shell.showItemInFolder(ws.file))
ipcMain.handle('snapshot:get', () => currentSnapshot())
ipcMain.handle('schema:list', () => {
  const p = active()
  if (!ws || !p) return []
  return p.sections.flatMap((s) => {
    const sc = ws!.getSchema(s.id)
    return sc ? [summaryOf(s.id, sc)] : []
  })
})
ipcMain.handle('schema:get', (_e, node: string) => ws?.getSchema(node) ?? null)

// The workspace file: its state, saving, conflicts, versions, where it is.
ipcMain.handle('workspace:state', () => workspaceState())
ipcMain.handle('workspace:save', () => ws?.save())
ipcMain.handle('workspace:resolve', (_e, take: 'theirs' | 'mine') => ws?.resolve(take))
ipcMain.handle('workspace:restore', (_e, version: number) => {
  try {
    ws?.restore(version)
    return { ok: true }
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('workspace:pickFile', async (_e, kind: 'save' | 'open', name?: string) => {
  if (kind === 'open') {
    const res = await dialog.showOpenDialog(win!, { title: 'Open a workspace file', filters: [{ name: 'Floodlight workspace', extensions: ['json'] }], properties: ['openFile'] })
    return res.canceled ? null : (res.filePaths[0] ?? null)
  }
  const res = await dialog.showSaveDialog(win!, { title: 'Where should the workspace file go?', defaultPath: defaultFile(name || ws?.body.name || 'Workspace'), filters: [{ name: 'Floodlight workspace', extensions: ['json'] }] })
  return res.canceled ? null : (res.filePath ?? null)
})
ipcMain.handle('workspace:create', (_e, name: string, file?: string) => {
  try {
    return createWorkspace(name, file)
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('workspace:open', (_e, file: string) => {
  try {
    const ref = openWorkspaceFile(file)
    void check()
    return ref
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('workspace:move', (_e, file: string) => {
  if (!ws) return { error: 'No workspace is open.' }
  if (!isAbsolute(file)) return { error: `Give the workspace file's full path (${file} isn't one).` }
  try {
    ws.moveTo(file)
    saveSettings({ workspaces: getSettings().workspaces.map((w) => (w.id === ws!.id ? { ...w, file } : w)) })
    return { ok: true }
  } catch (err) {
    return { error: (err as Error).message }
  }
})
// Where the file was looked for isn't where it is now (moved, or another device's path): point at it.
ipcMain.handle('workspace:locate', (_e, file: string) => {
  try {
    const { id, name } = Workspace.peek(file)
    const s = getSettings()
    saveSettings({ workspaces: [...s.workspaces.filter((w) => w.id !== id), { id, name, file }], activeProject: id })
    openActive()
    void check()
    return { ok: true }
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('workspace:info', () => workspaceInfo())

// Repos: connect one (then Claude maps it), change one, take one out; a watched repo's file history.
ipcMain.handle('repo:connect', async (_e, r: { url: string; name?: string; branch?: string; mode: 'watched' | 'readonly'; clonePath?: string; fromUrl?: boolean }, launch: boolean) => {
  try {
    // From its URL alone: its latest commit, fetched before it's added (a repo git can't reach adds nothing).
    const latest = r.fromUrl ? await latestCommit(r.url, r.branch) : undefined
    if (latest) await ensurePin({ url: r.url, git: { remote: r.url, branch: r.branch }, pin: latest.sha })
    const added = wsOps.addRepository({ ...r, ...(latest ? { pin: latest.sha, mode: 'readonly' as const } : {}) })
    const prompt = handoffPrompt('add_repository', added.id)
    const run = launch ? await launchClaude(prompt, added.clonedHere ?? app.getPath('home')) : { launched: false }
    return { repo: added, prompt, ...run }
  } catch (err) {
    return { error: (err as Error).message }
  }
})
// A repo read from its URL alone: pinned to its branch's latest commit, fetched into Floodlight's copy.
ipcMain.handle('repo:pinLatest', async (_e, id: string) => {
  try {
    return await pinLatest(id)
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('repo:update', (_e, id: string, patch: { name?: string; branch?: string | null; mode?: 'watched' | 'readonly'; clonePath?: string | null; pin?: null }) => {
  try {
    const out = wsOps.setRepository(id, patch)
    ws?.save()
    return out
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('repo:remove', (_e, id: string) => {
  const p = active()
  if (!p) return { error: 'No workspace is open.' }
  const gone = p.repos.find((r) => r.id === id)
  if (gone?.pin) dropCopy(copyDirFor(gone.url ?? gone.git.remote ?? '', copiesRoot()))
  const res = applyProject({ ...p, repos: p.repos.filter((r) => r.id !== id), sections: p.sections.filter((s) => s.repo !== id || s.source === 'user'), kindRules: p.kindRules.filter((k) => k.repo !== id) }, 'mcp')
  ws?.save(`Took the repo ${id} out`)
  return res
})
ipcMain.handle('repo:handoff', async (_e, task: 'onboard' | 'add_repository' | 'refresh', repo: string | undefined, launch: boolean) => {
  const prompt = handoffPrompt(task, repo)
  const cwd = (repo && active()?.repos.find((r) => r.id === repo)?.path) || app.getPath('home')
  return { prompt, ...(launch ? await launchClaude(prompt, cwd) : { launched: false }) }
})
ipcMain.handle('structure:history', async (_e, repo: string) => {
  const r = active()?.repos.find((x) => x.id === repo)
  if (!r) return []
  try {
    return await structureHistory(r, await tipOf(r, await branchOf(r)))
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('structure:view', async (_e, repo: string, sha: string | null) => {
  const r = active()?.repos.find((x) => x.id === repo)
  if (!r || !ws) return { error: 'No such repo.' }
  try {
    ws.setViewing(repo, sha ? { sha, structure: await structureAt(r, sha) } : null)
    if (!sha) void check()
    return { ok: true }
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('structure:openPr', async (_e, repo: string) => {
  try {
    return { url: await wsOps.openPullRequest(repo) }
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('structure:dropPending', (_e, repo: string) => ws?.dropPending(repo))
// The flow Claude showed on the fly (show_flow): kept only while the app runs, for its project.
let draft: { project: string; flow: SavedFlow } | null = null
const currentDraft = (): SavedFlow | null => (draft && draft.project === active()?.id ? draft.flow : null)
// A saved flow, shared: the part of the window showing it (rect, in window coordinates) as a JPEG, or a
// one-page PDF with its title, summary, that picture and its steps. Saved where the person picks.
interface FlowExport {
  format: 'jpeg' | 'pdf'
  rect: { x: number; y: number; width: number; height: number }
  title: string
  summary?: string
  steps: string[]
  workspace?: string
}
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
function flowPage(x: FlowExport, image: string): string {
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: A4 landscape; margin: 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Segoe UI', system-ui, sans-serif; color: #141414; }
    header { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; border-bottom: 2px solid #c8f250; padding-bottom: 6px; }
    h1 { margin: 0; font-size: 20px; letter-spacing: -0.01em; }
    .meta { font-size: 10px; color: #666; white-space: nowrap; }
    .summary { margin: 10px 0 0; font-size: 11.5px; line-height: 1.5; color: #333; }
    figure { margin: 12px 0 0; border-radius: 10px; overflow: hidden; background: #0a0a0a; page-break-inside: avoid; }
    figure img { display: block; width: 100%; max-height: 120mm; object-fit: contain; }
    h2 { margin: 14px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: #555; }
    ol { margin: 0; padding-left: 18px; columns: 2; column-gap: 28px; font-size: 10.5px; line-height: 1.45; }
    li { break-inside: avoid; margin-bottom: 3px; }
    footer { margin-top: 10px; font-size: 9px; color: #888; }
  </style></head><body>
    <header><h1>${esc(x.title)}</h1><span class="meta">${x.workspace ? `${esc(x.workspace)} · ` : ''}${date}</span></header>
    ${x.summary ? `<p class="summary">${esc(x.summary)}</p>` : ''}
    <figure><img src="${image}"></figure>
    ${x.steps.length ? `<h2>Steps</h2><ol>${x.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    <footer>Made with Floodlight</footer>
  </body></html>`
}
ipcMain.handle('flows:export', async (e, x: FlowExport) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  const rect = { x: Math.round(x.rect.x), y: Math.round(x.rect.y), width: Math.round(x.rect.width), height: Math.round(x.rect.height) }
  // Drawn again at 3x through Chromium's own screenshot (sharp at any size, whatever the screen); the
  // window's pixels as they are when that isn't possible.
  let image: Electron.NativeImage
  try {
    const dbg = e.sender.debugger
    const had = dbg.isAttached()
    if (!had) dbg.attach('1.3')
    try {
      const shot = (await dbg.sendCommand('Page.captureScreenshot', { format: 'png', clip: { ...rect, scale: 3 } })) as { data: string }
      image = nativeImage.createFromBuffer(Buffer.from(shot.data, 'base64'))
    } finally {
      if (!had) dbg.detach()
    }
  } catch (err) {
    log.warn(`flows: sharp capture failed, using the window's pixels: ${(err as Error).message}`)
    image = await e.sender.capturePage(rect)
  }
  if (image.isEmpty()) return { error: "Couldn't capture the flow." }
  const ext = x.format === 'pdf' ? 'pdf' : 'jpg'
  const name = `${x.title.replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'Flow'}.${ext}`
  // FLOODLIGHT_EXPORT_TO (tests only): save there without asking.
  const pick = process.env.FLOODLIGHT_EXPORT_TO ? { canceled: false, filePath: join(process.env.FLOODLIGHT_EXPORT_TO, name) } : await dialog.showSaveDialog(win!, {
    title: x.format === 'pdf' ? 'Save the flow as a PDF' : 'Save the flow as a JPEG',
    defaultPath: join(app.getPath(x.format === 'pdf' ? 'documents' : 'pictures'), name),
    filters: [x.format === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'JPEG', extensions: ['jpg', 'jpeg'] }]
  })
  if (pick.canceled || !pick.filePath) return { canceled: true }
  if (x.format === 'jpeg') writeFileSync(pick.filePath, image.toJPEG(92))
  else {
    const page = new BrowserWindow({ show: false, webPreferences: { offscreen: true, javascript: false } })
    try {
      await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(flowPage(x, image.toDataURL()))}`)
      writeFileSync(pick.filePath, await page.webContents.printToPDF({ pageSize: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true }))
    } finally {
      page.destroy()
    }
  }
  if (!process.env.FLOODLIGHT_EXPORT_TO) shell.showItemInFolder(pick.filePath)
  return { file: pick.filePath }
})
ipcMain.handle('flows:draft', () => currentDraft())
ipcMain.handle('flows:discardDraft', () => {
  draft = null
  send('flows', 'draft')
})
// Saves the flow shown on the fly, under a free id from its title.
ipcMain.handle('flows:saveDraft', () => {
  const p = active()
  const d = currentDraft()
  if (!p || !d) return null
  const taken = new Set(projects.listFlows(p.id).map((f) => f.id))
  let id = slug(d.title)
  for (let n = 2; taken.has(id); n++) id = `${slug(d.title)}-${n}`
  const { draft: _d, ...rest } = d
  const now = Date.now()
  const flow: SavedFlow = { ...rest, id, createdAt: now, updatedAt: now }
  projects.saveFlow(p.id, flow)
  draft = null
  send('flows', id)
  return id
})
ipcMain.handle('flows:favorite', (_e, id: string, on: boolean) => {
  const p = active()
  const f = p ? projects.favoriteFlow(p.id, id, on) : null
  if (f) send('flows', id)
  return !!f
})
ipcMain.handle('flows:list', () => {
  const p = active()
  return p ? projects.listFlows(p.id) : []
})
ipcMain.handle('flows:delete', (_e, id: string) => {
  const p = active()
  const gone = !!p && projects.deleteFlow(p.id, id)
  if (gone) send('flows', id)
  return gone
})
const pipelines = (): Pipeline[] => {
  const p = active()
  return p ? withNotes(readPipelines({ ...p, repos: p.repos.filter((r) => r.available) }), p) : []
}
ipcMain.handle('pipelines:get', () => pipelines())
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
      ...wsOps,
      project: () => active(),
      snapshot: () => currentSnapshot().snapshot,
      screenshot: (node) => screenshotNode(node),
      pipelines: () => pipelines(),
      workspaces: () => workspaceList().map((w) => ({ id: w.id, name: w.name, ...(w.id === getSettings().activeProject ? { open: true } : {}), ...(w.missing ? { missing: true } : {}), ...(w.stats ? { nodes: w.stats.nodes, repos: w.stats.repos } : {}) })),
      openWorkspace: (id) => {
        if (!getSettings().workspaces.some((w) => w.id === id)) throw new Error(`No workspace "${id}".`)
        saveSettings({ activeProject: id })
        openActive()
        if (openError) throw new Error(openError.error)
        void check()
        const p = active()
        if (p) send('project', p)
        return { id, name: p?.name ?? id }
      },
      environment: () => env(),
      sentry: () => { const c = getConnection('sentry'); return c ? { connected: true, org: c.org } : { connected: false } },
      connected: (id) => connectionStatus(id).connected,
      connectLink: (e) => connectPages.request(e.connection, e.service, EXTENSIONS.find((x) => x.id === e.plugin)!.connection!),
      openConfigure: (plugin) => {
        if (!win || win.isDestroyed()) return false
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
        win.webContents.send('open-configure', plugin)
        return true
      },
      layout: () => ws?.body.layout ?? emptyLayout(),
      // The same saves as the window's, routed as Claude's (structure to the repo's snapshot or pull
      // request); the window is told by the workspace, so it shows the change at once.
      saveProject: (c) => applyProject(c, 'mcp'),
      saveLayout: (l) => ws?.setLayout(l, 'mcp'),
      getSchema: (node) => ws?.getSchema(node) ?? null,
      saveSchema: (node, schema) => ws?.saveSchema(node, schema, 'mcp'),
      flows: () => {
        const p = active()
        return p ? projects.listFlows(p.id) : []
      },
      saveFlow: (f) => {
        const p = active()
        if (!p) return
        projects.saveFlow(p.id, f)
        send('flows', f.id)
      },
      draft: () => currentDraft(),
      showFlow: (f) => {
        const p = active()
        if (!p) return
        draft = { project: p.id, flow: f }
        send('flows', 'draft')
      },
      deleteFlow: (id) => {
        const p = active()
        const gone = !!p && projects.deleteFlow(p.id, id)
        if (gone) send('flows', id)
        return gone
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
  setCacheRoot(join(app.getPath('userData'), 'cache'))
  // 0.1.x mapped one repo from settings: into a project, then (like every project from before
  // workspaces) into a workspace file.
  if (!getSettings().activeProject && !getSettings().workspaces.length) projects.migrateOldSetup(oldRepoPath())
  moveOldProjects()
  openActive()
  createWindow()
  applyMcp()
  void check()
  setInterval(() => void check(), CHECK_EVERY)
  startUpdater((s: UpdateState) => send('update', s))
})

app.on('window-all-closed', () => app.quit())
app.on('will-quit', () => {
  ws?.save() // what's waiting for a quiet spell goes to the file now
  mcp?.stop()
  connectPages.stop()
})
