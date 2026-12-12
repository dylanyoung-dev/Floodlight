import { slug, type SavedFlow } from '../shared/flows'
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { execFile, spawn } from 'child_process'
import { readPipelines } from './pipelines'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createHash } from 'crypto'
import { isAbsolute, join } from 'path'
import type { Drift, GitInfo, Kind, MapLayout, ProjectConfig, RepoRef, Settings, Snapshot, Surface, UpdateState, WatchState, WorkspaceRef, WorkspaceState } from '../shared/types'
import { emptyLayout } from '../shared/types'
import { summaryOf } from '../shared/schema'
import { emptyBody, repoKey, STRUCTURE_FILE, type DeviceRepo, type Origin } from '../shared/workspace'
import { getSettings, oldRepoPath, saveSettings, setApiKey } from './settings'
import { SCAN_VERSION, commitSource, drift, emptySource, folderSource, scanProject, type Source } from './scan'
import { ensureCommit, findTarget, type Target } from './watch'
import { loadCache, saveCache } from './filecache'
import { gitInfo } from './detect'
import * as projects from './projects'
import { Workspace } from './store'
import { branchOf, openStructurePr, setCacheRoot, structureAt, structureHistory, tipOf } from './repos'
import type { RepoInfo, WorkspaceInfo, WorkspaceOps } from './workspaceTools'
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

// ---- the open workspace ----
// A workspace file (store.ts) holds the map; this device adds where each repo is cloned (settings) and
// its own live data, flows and pending changes (projects.ts). See shared/workspace.ts for the levels.
let ws: Workspace | null = null
let openError: { id: string; file: string; error: string } | null = null

// Where each of the workspace's repos is cloned on this device (only folders that are there).
function deviceRepos(): Record<string, DeviceRepo> {
  const clones = getSettings().clones
  return Object.fromEntries((ws?.body.repos ?? []).flatMap((r) => (clones[repoKey(r.url)] && existsSync(clones[repoKey(r.url)]) ? [[r.id, { path: clones[repoKey(r.url)] }]] : [])))
}
const active = (): ProjectConfig | null => (ws ? ws.project(deviceRepos()) : null)
const env = (): string => getSettings().environment

// Remembers where repos are cloned on this device (never in the workspace file).
function rememberClones(device: Record<string, DeviceRepo>): void {
  if (!ws) return
  const clones = { ...getSettings().clones }
  let changed = false
  for (const [id, d] of Object.entries(device)) {
    const r = ws.body.repos.find((x) => x.id === id)
    if (r && d.path && clones[repoKey(r.url)] !== d.path) (clones[repoKey(r.url)] = d.path), (changed = true)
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
  rememberClones(ws.apply(projects.normalize(config), origin))
  return { ok: true, config: active()! }
}

function currentSnapshot(): { snapshot: Snapshot | null; drift: Drift | null } {
  const p = active()
  const latest = p ? projects.latestSnapshot(p.id, env()) : null
  if (!p || !latest) return { snapshot: null, drift: null }
  return { snapshot: latest, drift: drift(projects.previousSnapshot(p.id, env()), latest) }
}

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
    .update(JSON.stringify({ s: p.sections, k: p.kindRules, e: p.edges, r: p.repos.map((r) => [r.id, r.path, r.git.branch]) }))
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
    const latest = projects.latestSnapshot(p.id, env())
    const targets: { repo: RepoRef; target?: Target }[] = []
    for (const r of p.repos) {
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
      const prev = projects.saveSnapshot(p.id, env(), next)
      log.info(`read: ${p.name}, ${p.repos.length} repo(s), ${next.surfaces.length} sections in ${Date.now() - t0} ms`)
      send('snapshot', { snapshot: next, drift: drift(prev, next) })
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

// One read per repo, as one: sections, what's inside them, tests and gaps from each; the lines are the
// workspace's (between repos too) and the ones Floodlight draws from each repo's tests.
function mergeSnapshots(p: ProjectConfig, parts: Snapshot[], sig: string, shas: Record<string, string>): Snapshot {
  const surfaces: Surface[] = []
  let other: Surface | undefined
  for (const s of parts.flatMap((x) => x.surfaces)) {
    if (s.id !== '_other') surfaces.push(s)
    else if (!other) other = { ...s, tests: { ...s.tests }, files: { ...s.files }, specs: [...(s.specs ?? [])] }
    else {
      for (const [k, n] of Object.entries(s.tests)) other.tests[k as Kind] = (other.tests[k as Kind] ?? 0) + (n ?? 0)
      for (const [k, n] of Object.entries(s.files ?? {})) other.files![k as Kind] = (other.files![k as Kind] ?? 0) + (n ?? 0)
      other.specs!.push(...(s.specs ?? []))
    }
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
    tests: parts.flatMap((x) => x.tests ?? []),
    takenAt: Date.now(),
    surfaces,
    children: Object.assign({}, ...parts.map((x) => x.children ?? {})),
    edges: [...p.edges.filter((e) => ids.has(e.from) && ids.has(e.to)), ...parts.flatMap((x) => x.edges.filter((e) => e.auto))],
    gaps: parts.flatMap((x) => x.gaps),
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
const wsOps: WorkspaceOps = {
  info: workspaceInfo,
  createWorkspace,
  addRepository: (r) => {
    const p = active()
    if (!p) throw new Error('No workspace is open.')
    const name = r.name || r.url.replace(/\.git$/, '').split(/[/:\\]/).pop() || 'repo'
    const id = freeRepoId(name, new Set(p.repos.map((x) => x.id)))
    const res = applyProject({ ...p, repos: [...p.repos, { id, name, path: r.clonePath ?? '', git: { remote: r.url, ...(r.branch ? { branch: r.branch } : {}) }, url: r.url, mode: r.mode }] }, 'app')
    if ('error' in res) throw new Error(res.error)
    ws!.save(`Added the repo ${name}`)
    return repoInfo(id)
  },
  setRepository: (id, patch) => {
    const p = active()
    const r = p?.repos.find((x) => x.id === id)
    if (!p || !r) throw new Error(`No repo "${id}".`)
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
      git: { ...r.git, ...(patch.branch !== undefined ? { branch: patch.branch ?? undefined } : {}) }
    }
    const res = applyProject({ ...p, repos: p.repos.map((x) => (x.id === id ? next : x)) }, 'app')
    if ('error' in res) throw new Error(res.error)
    onWorkspaceChanged()
    return repoInfo(id)
  },
  recordRead: (repo, commit) => ws?.recordRead(repo, commit),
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
  if (update.environment) void check()
  return s
})
ipcMain.handle('settings:openData', () => shell.openPath(app.getPath('userData')))
ipcMain.handle('settings:setApiKey', (_e, key: string | null) => {
  setApiKey(key?.trim() || null)
  return getSettings()
})

ipcMain.handle('projects:list', () => getSettings().workspaces.map((w) => ({ id: w.id, name: w.name, path: w.file })))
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
ipcMain.handle('project:delete', (_e, id: string) => {
  const s = getSettings()
  saveSettings({ workspaces: s.workspaces.filter((w) => w.id !== id), ...(s.activeProject === id ? { activeProject: null } : {}) })
  if (s.activeProject === id) openActive()
  void check()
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
ipcMain.handle('repo:connect', async (_e, r: { url: string; name?: string; branch?: string; mode: 'watched' | 'readonly'; clonePath?: string }, launch: boolean) => {
  try {
    const added = wsOps.addRepository(r)
    const prompt = handoffPrompt('add_repository', added.id)
    const run = launch ? await launchClaude(prompt, added.clonedHere ?? app.getPath('home')) : { launched: false }
    return { repo: added, prompt, ...run }
  } catch (err) {
    return { error: (err as Error).message }
  }
})
ipcMain.handle('repo:update', (_e, id: string, patch: { name?: string; branch?: string | null; mode?: 'watched' | 'readonly'; clonePath?: string | null }) => {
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
ipcMain.handle('pipelines:get', () => {
  const p = active()
  return p ? readPipelines({ ...p, repos: p.repos.filter((r) => r.available) }) : []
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
      ...wsOps,
      project: () => active(),
      snapshot: () => currentSnapshot().snapshot,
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
})
