import { join } from 'path'
import skill from '../../resources/skills/floodlight-mapping/SKILL.md?raw'
import type { KindRule, ProjectConfig, RouteRule, SectionConfig, Snapshot } from '../shared/types'
import { KINDS, type Kind } from '../shared/types'
import { SKIP_DIRS } from './detect'
import { fileAt, listFiles } from './repos'

// The tools, prompts and resources for the workspace itself and for mapping repos into it: the
// floodlight-mapping skill (resources/skills/floodlight-mapping/SKILL.md), shipped with the MCP server so
// any Claude connected to it gets the same steps. The map's own tools are in mapTools.ts.

export interface RepoInfo {
  id: string
  name: string
  url: string
  branch?: string
  mode: 'watched' | 'readonly'
  file?: string // watched: the structure file
  clonedHere: string | null // where it's cloned on this device
  pin?: string // mapped from its URL alone: the commit Floodlight reads, from its own copy
  copy?: boolean // that copy is on this device
  mappedFrom?: string // the commit its structure was mapped from
  mapped: boolean
  nodes: number
  pendingChange?: boolean // watched: changes on this device not in the repo yet
}
export interface WorkspaceInfo {
  workspace: { id: string; name: string; file: string; version: number; unsaved: boolean } | null
  repos: RepoInfo[]
  environments: { id: string; name: string }[]
  device: string
  knownWorkspaces: { id: string; name: string; file: string }[]
}

export interface WorkspaceOps {
  info(): WorkspaceInfo
  createWorkspace(name: string, file?: string): { id: string; file: string }
  addRepository(r: { url: string; name?: string; branch?: string; mode: 'watched' | 'readonly'; clonePath?: string; pin?: string }): RepoInfo
  setRepository(id: string, patch: { name?: string; branch?: string | null; mode?: 'watched' | 'readonly'; clonePath?: string | null; pin?: string | null }): RepoInfo
  recordRead(repo: string, commit: string): void
  latestCommit(url: string, branch?: string): Promise<{ branch: string; sha: string }> // asked of the remote with this machine's git
  pinLatest(repo: string): Promise<RepoInfo & { commit: string }>
  codeOf(repo: string): Promise<{ dir: string; sha: string; repo: string }> // a repo's code here, and the commit to read
  readNow(): Promise<Snapshot | null> // reads (when anything changed) and waits for it
  saveChanges(note: string): { saved: number } | { conflict: true } | { unchanged: true }
  openPullRequest(repo: string, title?: string, body?: string): Promise<string>
  workspaces?(): { id: string; name: string; open?: boolean; missing?: boolean; nodes?: number; repos?: number }[] // every workspace this device knows
  openWorkspace?(id: string): { id: string; name: string } // makes it the open one, in the window too
}

type Args = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const MODE = { type: 'string', enum: ['readonly', 'watched'], description: 'readonly: nothing is written to the repo, its structure is a snapshot in the workspace. watched: its structure is a file in the repo, changed by pull request.' }

export const WORKSPACE_TOOLS = [
  {
    name: 'get_guidance',
    description:
      "How to map repos into Floodlight (the floodlight-mapping skill), with the workspace's current settings: its repos, their modes, and where each is cloned on this device. Read it before onboarding, adding a repository, refreshing a read only repo, or changing a watched repo's structure.",
    inputSchema: { type: 'object', properties: { task: { type: 'string', enum: ['onboard', 'add_repository', 'refresh', 'watched'], description: 'What you are about to do.' }, repo: { type: 'string', description: 'For add_repository or refresh: the repo (id or URL).' } } }
  },
  {
    name: 'list_workspaces',
    description: 'Every workspace this device knows: id, name, which one is open, and its size. The map tools work on the open one; open_workspace switches.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'open_workspace',
    description: 'Open another workspace (list_workspaces for the ids). The window switches to it too, and every map tool works on it from then on.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'rescan',
    description: "Read the workspace's repos again now and wait for it: each repo at its branch's latest commit, or at its pinned commit when it's read from its URL (latest: true moves those to their branch's latest first). Answers the commit read and when, and the counts.",
    inputSchema: { type: 'object', properties: { latest: { type: 'boolean', description: 'Move pinned repos to the latest commit on their branch first.' } } }
  },
  {
    name: 'get_settings',
    description: "The open workspace (its file and version), its repos (id, URL, branch, mode, whether it's cloned on this device and where, the commit its structure was mapped from), environments, and the other workspaces this device knows.",
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'create_workspace',
    description:
      "Make a new workspace file and open it. With repo_url, map a repo from its URL alone, no clone needed: Floodlight fetches the latest commit of its default branch with this machine's git (public, or private where git here already has access), adds it read only and pinned to that commit, reads it once, and returns the commit and the top of its file tree. Then read it with repo_tree and read_file. Fails in plain words, creating nothing, when git here can't reach the repo.",
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        repo_url: { type: 'string', description: 'The repo to map, e.g. https://github.com/acme/shop.' },
        location: { type: 'string', description: 'A folder for the workspace file, or its full path (.floodlight.json). Default: the Floodlight folder in Documents.' }
      },
      required: ['name']
    }
  },
  {
    name: 'repo_tree',
    description: "A repo's files and folders at the commit the workspace reads (a pinned repo's commit, else the last read). Folders deeper than depth come back as one entry with their file count. Paged.",
    inputSchema: {
      type: 'object',
      properties: {
        repo: { type: 'string', description: 'The repo id (or URL).' },
        path: { type: 'string', description: 'A folder to list. Default: the root.' },
        depth: { type: 'number', description: 'Levels below path to show. Default 2.' },
        page: { type: 'number', description: 'Default 1.' }
      },
      required: ['repo']
    }
  },
  {
    name: 'read_file',
    description: "A file's text at the commit the workspace reads for that repo, with line numbers. At most 1,500 lines or 120 KB per call; it says when it's cut and where to go on.",
    inputSchema: {
      type: 'object',
      properties: { repo: { type: 'string' }, path: { type: 'string' }, start_line: { type: 'number' }, end_line: { type: 'number' } },
      required: ['repo', 'path']
    }
  },
  {
    name: 'set_plugin_rules',
    description:
      "Store the rules a plugin's runner follows for one repo, written after reading its code, then read again and return what the runners found, with the files no node owns. code: which paths each node owns ({ \"<node id>\": [\"apps/web/\", ...] }; a node's listed paths are replaced). testing: test kind rules ([{ path, kind, node? }], replacing the repo's; kinds: unit, smoke, regression, e2e, tooling). pages: where each web app's pages are ({ \"<node id>\": [{ files: 'web/src/pages/**/*.vue', root: 'web/src/pages', kind?: 'page'|'api', prefix?: '/api' }] }; a file under root is a route by its path: index/page/route files are their folder, [id] and $id are :id, [...x] is *, (group) folders add nothing; an empty list clears).",
    inputSchema: {
      type: 'object',
      properties: { repo: { type: 'string' }, plugin: { type: 'string', enum: ['code', 'testing', 'pages'] }, rules: { description: 'See the description for each plugin.' } },
      required: ['repo', 'plugin', 'rules']
    }
  },
  {
    name: 'save_map',
    description: 'Save the map changes since the last save as one workspace version, stamped with the commit of each read only repo it describes, with a note saying what was done.',
    inputSchema: { type: 'object', properties: { note: { type: 'string', description: 'What changed, e.g. "Mapped acme/shop".' } }, required: ['note'] }
  },
  {
    name: 'add_repository',
    description: "Add a repo to the open workspace (then map it: get_guidance { task: 'add_repository' }). Read only unless the person wants it watched.",
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: "Where it is cloned from, e.g. https://github.com/acme/billing. Read only with no clone_path: Floodlight fetches its latest commit itself with this machine's git and pins it (no clone needed); then read it with repo_tree and read_file." },
        name: { type: 'string' },
        branch: { type: 'string', description: 'The branch to follow. Default: its default branch.' },
        mode: MODE,
        clone_path: { type: 'string', description: "Where it's cloned on this device, if it is." }
      },
      required: ['url', 'mode']
    }
  },
  {
    name: 'set_repository',
    description: "Change a workspace repo: its name, the branch it follows, its mode, or where it's cloned on this device (that stays on this device). null clears.",
    inputSchema: {
      type: 'object',
      properties: { repo: { type: 'string' }, name: { type: 'string' }, branch: { type: ['string', 'null'] }, mode: MODE, clone_path: { type: ['string', 'null'] } },
      required: ['repo']
    }
  },
  {
    name: 'record_read',
    description: "Record which commit a read only repo's snapshot was mapped from, after mapping or refreshing it (git rev-parse HEAD in the clone you read).",
    inputSchema: { type: 'object', properties: { repo: { type: 'string' }, commit: { type: 'string' } }, required: ['repo', 'commit'] }
  },
  {
    name: 'save_changes',
    description: 'Save the changes made since the last save as one workspace version, with a note saying what was done. Call it when a piece of work is done; otherwise they save themselves after 30 s without a call.',
    inputSchema: { type: 'object', properties: { note: { type: 'string', description: 'What changed, e.g. "Mapped billing-service and linked it to the web app".' } }, required: ['note'] }
  },
  {
    name: 'open_pull_request',
    description:
      "For a watched repo: open this device's changes to its structure as a pull request that writes its structure file, on a new branch off the branch it follows. Needs the repo cloned on this device and gh signed in. Returns the pull request's URL.",
    inputSchema: { type: 'object', properties: { repo: { type: 'string' }, title: { type: 'string' }, body: { type: 'string' } }, required: ['repo'] }
  }
]
export const WORKSPACE_TOOL_NAMES = new Set(WORKSPACE_TOOLS.map((t) => t.name))

// The repo a task names, by id or URL.
const findRepo = (info: WorkspaceInfo, ref: string): RepoInfo | undefined => info.repos.find((r) => r.id === ref || r.url === ref || r.url.replace(/\.git$/, '') === ref.replace(/\.git$/, ''))

const TASKS: Record<string, string> = {
  onboard: 'Onboard: map every repo in the workspace, then the lines between them (see "Onboard" below).',
  add_repository: 'Add a repository: map this one repo and link it to what is already on the map, without redoing the rest (see "Add a repository" below).',
  refresh: "Refresh: map this read only repo again from its branch's latest commit into a new snapshot (see \"Refresh a read only repo\" below).",
  watched: 'Watched repo: change its structure and open the change as a pull request (see "Watched repos" below).'
}

export function guidance(info: WorkspaceInfo, task?: string, repo?: string): string {
  const r = repo ? findRepo(info, repo) : undefined
  const head = [
    '# Your task',
    '',
    task && TASKS[task] ? TASKS[task] : 'Read the guidance below, then do what the person asked.',
    ...(repo ? ['', r ? `Repo: ${r.name} (id "${r.id}", ${r.url}${r.branch ? `, branch ${r.branch}` : ''}, ${r.mode === 'readonly' ? 'read only' : 'watched'}).` : `Repo: ${repo} (not in the workspace yet: add_repository first).`] : []),
    '',
    '# Current settings',
    '',
    '```json',
    JSON.stringify(info, null, 1),
    '```',
    ''
  ]
  return `${head.join('\n')}\n${skill.replace(/^---[\s\S]*?---\s*/, '')}`
}

export const PROMPTS = [
  { name: 'onboard', title: 'Onboard: map every repo', description: 'Map every repo in the Floodlight workspace and the lines between them.', arguments: [] },
  {
    name: 'add_repository',
    title: 'Add a repository',
    description: 'Map one repo into the Floodlight workspace and link it to what is already on the map.',
    arguments: [
      { name: 'repo', description: 'The repo: its URL, or its id in the workspace', required: true },
      { name: 'mode', description: 'readonly (default) or watched', required: false }
    ]
  },
  { name: 'refresh', title: 'Refresh a read only repo', description: "Map a read only repo again from its branch's latest code.", arguments: [{ name: 'repo', description: 'The repo id or URL', required: true }] }
]

// A prompt's text: what to do, the settings now, and the skill.
export function promptText(info: WorkspaceInfo, name: string, args: Record<string, string>): string {
  const task = name === 'onboard' ? 'onboard' : name === 'refresh' ? 'refresh' : 'add_repository'
  const ask =
    name === 'add_repository'
      ? `Add the repository ${args.repo} to the Floodlight workspace${args.mode ? ` as ${args.mode}` : ''} (add_repository if it isn't there yet), map it, link it to what's on the map, and save_changes.`
      : name === 'refresh'
        ? `Refresh the Floodlight snapshot of ${args.repo} from its latest code, record_read the commit, and save_changes.`
        : 'Onboard this Floodlight workspace: map every repo and the lines between them, and save_changes after each repo.'
  return `${ask}\n\n${guidance(info, task, args.repo)}`
}

export const RESOURCES = [
  { uri: 'floodlight://skill/floodlight-mapping', name: 'floodlight-mapping', title: 'How to map repos into Floodlight', mimeType: 'text/markdown', description: 'The mapping skill: onboarding, adding a repository, refreshing, watched repos, how to read a repo.' },
  { uri: 'floodlight://settings', name: 'settings', title: 'Workspace settings', mimeType: 'application/json', description: "The open workspace, its repos and modes, and where they're cloned on this device." }
]
export const skillText = (): string => skill

// ---- reading a repo at its commit, for Claude ----

// The map's configuration, to write plugin rules into (the same as the map tools use).
export interface ConfigOps {
  project(): ProjectConfig | null
  saveProject(c: ProjectConfig): { ok: true; config: ProjectConfig } | { error: string }
}

// A commit's file list, kept while paging through it (a commit never changes).
const listings = new Map<string, Promise<{ path: string; size: number }[]>>()
const filesAt = (dir: string, sha: string): Promise<{ path: string; size: number }[]> => {
  const key = `${dir}@${sha}`
  if (!listings.has(key)) {
    if (listings.size > 20) listings.delete(listings.keys().next().value!)
    listings.set(key, listFiles(dir, sha).catch((err) => (listings.delete(key), Promise.reject(err))))
  }
  return listings.get(key)!
}
const PAGE = 300
const cleanPath = (p: string): string => p.replace(/\\/g, '/').replace(/^\.?\/+|\/+$/g, '')

// Files and folders under path, to depth levels; deeper folders as one entry with their file count.
export function treeOf(files: { path: string; size: number }[], path: string, depth: number): { path: string; type: 'file' | 'folder'; size?: number; files?: number }[] {
  const base = cleanPath(path)
  const folders = new Map<string, number>()
  const out: { path: string; type: 'file' | 'folder'; size?: number; files?: number }[] = []
  for (const f of files) {
    if (base && !f.path.startsWith(base + '/')) continue
    const parts = (base ? f.path.slice(base.length + 1) : f.path).split('/')
    if (parts.length <= depth) out.push({ path: f.path, type: 'file', size: f.size })
    else {
      const folder = [base, ...parts.slice(0, depth)].filter(Boolean).join('/') + '/'
      folders.set(folder, (folders.get(folder) ?? 0) + 1)
    }
  }
  // folders first, then files
  return [...[...folders].map(([p, n]) => ({ path: p, type: 'folder' as const, files: n })), ...out].sort((x, y) => (x.type === y.type ? x.path.localeCompare(y.path) : x.type === 'folder' ? -1 : 1))
}

// What doesn't count as code a node could own: assets, lock files, editor and repo settings.
const NOT_CODE = /\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|mp4|mp3|pdf|zip|lock)$|(^|\/)(\.git\w*|\.vscode|\.idea|\.editorconfig|\.prettier\w*|LICENSE[^/]*|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i
const under = (file: string, dir: string): boolean => !dir || file === dir || file.startsWith(dir.replace(/\/$/, '') + '/')

// What a read found for one repo's nodes, and the files none of them own: what set_plugin_rules returns.
function findings(project: ProjectConfig, snap: Snapshot | null, repo: string, files: { path: string }[], plugin: string): Record<string, unknown> {
  const nodes = project.sections.filter((c) => (c.repo ?? project.repos[0]?.id) === repo)
  const surface = (id: string): Snapshot['surfaces'][number] | undefined => [...(snap?.surfaces ?? []), ...Object.values(snap?.children ?? {}).flat()].find((s) => s.id === id)
  const owned = nodes.flatMap((c) => (c.paths ?? []).map(cleanPath))
  const loose = files.map((f) => f.path).filter((p) => !p.split('/').some((d) => SKIP_DIRS.has(d)) && !NOT_CODE.test(p) && !owned.some((d) => under(p, d)))
  const byFolder = new Map<string, number>()
  for (const p of loose) {
    const f = p.includes('/') ? p.split('/').slice(0, Math.min(2, p.split('/').length - 1)).join('/') + '/' : '(root)'
    byFolder.set(f, (byFolder.get(f) ?? 0) + 1)
  }
  const per = nodes.map((c) => {
    const ext = surface(c.id)?.ext
    const row: Record<string, unknown> = { node: c.id }
    if (plugin === 'code') Object.assign(row, { paths: c.paths ?? [], sourceFiles: ext?.code?.sourceFiles ?? 0 })
    if (plugin === 'testing') Object.assign(row, { tests: ext?.testing?.counts ?? {}, testFiles: ext?.testing?.files ?? {}, ...(ext?.testing?.coverage ? { coverage: { files: ext.testing.coverage.files, tested: ext.testing.coverage.tested } } : {}) })
    if (plugin === 'pages') {
      const ps = ext?.pages?.pages ?? []
      Object.assign(row, { pages: ps.filter((x) => x.kind === 'page').length, apiRoutes: ps.filter((x) => x.kind === 'api').length, sample: ps.slice(0, 8).map((x) => `${x.kind} ${x.route}`) })
    }
    return row
  })
  return {
    read: snap ? { commit: snap.repoShas?.[repo], via: snap.via } : null,
    nodes: plugin === 'pages' ? per.filter((r) => (r.pages as number) || (r.apiRoutes as number) || nodes.find((c) => c.id === r.node)?.routes?.length) : per,
    unowned: { files: loose.length, byFolder: [...byFolder].sort((x, y) => y[1] - x[1]).slice(0, 25).map(([folder, n]) => ({ folder, files: n })), sample: loose.slice(0, 20) }
  }
}

export async function callWorkspaceTool(ops: WorkspaceOps & ConfigOps, name: string, a: Args): Promise<unknown> {
  const info = ops.info()
  const repoOf = (ref: string): RepoInfo => {
    const r = findRepo(info, ref)
    if (!r) throw new Error(`No repo "${ref}" in the workspace. Repos: ${info.repos.map((x) => `${x.id} (${x.url})`).join(', ') || 'none yet'}.`)
    return r
  }
  const mode = (v: unknown): 'watched' | 'readonly' | undefined => (v === 'watched' || v === 'readonly' ? v : undefined)
  switch (name) {
    case 'get_guidance':
      return guidance(info, str(a.task) || undefined, str(a.repo) || undefined)
    case 'get_settings':
      return info
    case 'list_workspaces':
      if (!ops.workspaces) throw new Error('Not available here.')
      return { workspaces: ops.workspaces() }
    case 'open_workspace': {
      if (!ops.openWorkspace) throw new Error('Not available here.')
      const id = str(a.id)
      const known = ops.workspaces?.() ?? []
      const w = known.find((x) => x.id === id) ?? known.find((x) => x.name.toLowerCase() === id.toLowerCase())
      if (!w) throw new Error(`No workspace "${id}". Workspaces: ${known.map((x) => `${x.id} (${x.name})`).join(', ')}.`)
      return { opened: ops.openWorkspace(w.id) }
    }
    case 'rescan': {
      const p = ops.project()
      if (!p) throw new Error('No workspace is open.')
      const started = Date.now()
      const moved: Record<string, string> = {}
      if (a.latest === true) for (const r of p.repos.filter((x) => x.pin)) moved[r.id] = (await ops.pinLatest(r.id)).commit
      const snap = await ops.readNow()
      if (!snap) throw new Error("Nothing was read: no repo's code is on this device or reachable from its URL.")
      return {
        commit: snap.sha ?? snap.commit ?? null,
        branch: snap.branch ?? null,
        ...(snap.repoShas ? { repos: snap.repoShas } : {}),
        readAt: new Date(snap.takenAt).toISOString(),
        nodes: snap.surfaces.length,
        ...(Object.keys(moved).length ? { movedToLatest: moved } : {}),
        ...(snap.takenAt < started ? { unchanged: 'Nothing changed since that read (same commits, same structure), so it stands.' } : {})
      }
    }
    case 'create_workspace': {
      if (!str(a.name)) throw new Error('Give the workspace a name.')
      const url = str(a.repo_url)
      const latest = url ? await ops.latestCommit(url) : undefined // before anything's made: a repo git can't reach makes nothing
      const where = str(a.location) || str(a.file)
      const file = !where ? undefined : /\.json$/i.test(where) ? where : join(where, `${str(a.name).replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'Workspace'}.floodlight.json`)
      const created = ops.createWorkspace(str(a.name), file)
      if (!url || !latest) return { created }
      const added = ops.addRepository({ url, mode: 'readonly', pin: latest.sha })
      const code = await ops.codeOf(added.id)
      await ops.readNow()
      const files = await filesAt(code.dir, code.sha)
      return {
        created,
        repo: { id: added.id, url, branch: latest.branch, commit: latest.sha, files: files.length },
        tree: treeOf(files, '', 1).slice(0, PAGE),
        next: 'Read the tree (repo_tree) and the files that matter (read_file), build the nodes and lines, write plugin rules (set_plugin_rules), then save_map.'
      }
    }
    case 'repo_tree': {
      const code = await ops.codeOf(repoOf(str(a.repo)).id)
      const depth = Math.max(1, Math.min(8, Number(a.depth) || 2))
      const all = treeOf(await filesAt(code.dir, code.sha), str(a.path), depth)
      const page = Math.max(1, Math.floor(Number(a.page) || 1))
      const pages = Math.max(1, Math.ceil(all.length / PAGE))
      return { repo: code.repo, commit: code.sha, path: cleanPath(str(a.path)) || '/', depth, entries: all.slice((page - 1) * PAGE, page * PAGE), page, pages, ...(page < pages ? { more: `page ${page + 1} of ${pages}` } : {}) }
    }
    case 'read_file': {
      const code = await ops.codeOf(repoOf(str(a.repo)).id)
      const path = cleanPath(str(a.path))
      const text = await fileAt(code.dir, code.sha, path)
      if (text === null) {
        const there = (await filesAt(code.dir, code.sha)).some((f) => f.path === path)
        throw new Error(there ? `${path} isn't text (an image or other binary file).` : `No file ${path} at ${code.sha.slice(0, 7)}. repo_tree lists what's there.`)
      }
      const lines = text.split('\n')
      const start = Math.max(1, Math.floor(Number(a.start_line) || 1))
      let end = Math.min(lines.length, Math.floor(Number(a.end_line) || lines.length), start + 1499)
      let body = lines.slice(start - 1, end)
      let size = 0
      const kept: string[] = []
      for (const l of body) {
        size += l.length + 1
        if (size > 120_000) break
        kept.push(l)
      }
      if (kept.length < body.length) (end = start + kept.length - 1), (body = kept)
      const cut = end < Math.min(lines.length, Math.floor(Number(a.end_line) || lines.length))
      return {
        repo: code.repo,
        commit: code.sha,
        path,
        lines: `${start}-${end} of ${lines.length}`,
        ...(cut ? { cut: `Cut at line ${end}: call again with start_line ${end + 1}.` } : {}),
        text: body.map((l, i) => `${start + i}\t${l}`).join('\n')
      }
    }
    case 'set_plugin_rules': {
      const r = repoOf(str(a.repo))
      const plugin = str(a.plugin)
      const project = ops.project()
      if (!project) throw new Error('No workspace is open.')
      const mine = (c: SectionConfig): boolean => (c.repo ?? project.repos[0]?.id) === r.id
      const node = (id: string): SectionConfig => {
        const c = project.sections.find((x) => x.id === id)
        if (!c) throw new Error(`No node "${id}". Nodes in ${r.id}: ${project.sections.filter(mine).map((x) => x.id).join(', ') || 'none yet'}.`)
        return c
      }
      const rules = a.rules
      let next: ProjectConfig
      if (plugin === 'code' || plugin === 'pages') {
        if (!rules || typeof rules !== 'object' || Array.isArray(rules)) throw new Error(`For ${plugin}, rules is an object by node id.`)
        const by = rules as Record<string, unknown>
        for (const id of Object.keys(by)) node(id)
        next = {
          ...project,
          sections: project.sections.map((c) => {
            if (!(c.id in by)) return c
            const v = by[c.id]
            if (!Array.isArray(v)) throw new Error(`${c.id}: give a list.`)
            if (plugin === 'code') return { ...c, paths: v.map((p) => cleanPath(String(p))).filter(Boolean) }
            const routes: RouteRule[] = v.map((x) => {
              const o = x as Record<string, unknown>
              if (!str(o.files) || typeof o.root !== 'string') throw new Error(`${c.id}: each rule needs files (a glob) and root (a folder).`)
              return { files: str(o.files), root: cleanPath(o.root), ...(o.kind === 'api' ? { kind: 'api' as const } : {}), ...(str(o.prefix) ? { prefix: str(o.prefix) } : {}) }
            })
            return { ...c, routes: routes.length ? routes : undefined }
          })
        }
      } else if (plugin === 'testing') {
        if (!Array.isArray(rules)) throw new Error('For testing, rules is a list of { path, kind, node? }.')
        const kinds: KindRule[] = rules.map((x) => {
          const o = x as Record<string, unknown>
          const kind = str(o.kind) as Kind
          if (!str(o.path)) throw new Error('Each testing rule needs a path (a folder).')
          if (!KINDS.includes(kind)) throw new Error(`No test kind "${kind}". Kinds: ${KINDS.join(', ')}.`)
          return { path: cleanPath(str(o.path)), kind, ...(str(o.node) ? { section: node(str(o.node)).id } : {}), repo: r.id, source: "Claude's rule" }
        })
        next = { ...project, kindRules: [...project.kindRules.filter((k) => (k.repo ?? project.repos[0]?.id) !== r.id), ...kinds] }
      } else throw new Error('plugin is code, testing or pages.')
      const saved = ops.saveProject(next)
      if ('error' in saved) throw new Error(saved.error)
      const snap = await ops.readNow()
      const code = await ops.codeOf(r.id).catch(() => null)
      return { saved: plugin, ...findings(ops.project()!, snap, r.id, code ? await filesAt(code.dir, code.sha) : [], plugin) }
    }
    case 'save_map': {
      const p = ops.project()
      const snap = await ops.readNow()
      const commits: Record<string, string> = {}
      for (const r of p?.repos ?? []) {
        if (r.mode !== 'readonly') continue
        const sha = r.pin ?? snap?.repoShas?.[r.id]
        if (sha && /^[0-9a-f]{40}$/.test(sha)) (ops.recordRead(r.id, sha), (commits[r.id] = sha))
      }
      const out = ops.saveChanges(str(a.note) || 'Map changes from Claude')
      if ('conflict' in out) throw new Error('Not saved: the workspace file changed on another device since it was loaded. The person chooses which to keep in the app; your changes are kept until then.')
      return { ...out, commits }
    }
    case 'add_repository': {
      if (!info.workspace) throw new Error('No workspace is open. The person can make one in the app, or create_workspace.')
      if (!str(a.url)) throw new Error('Give the repo URL.')
      if (!mode(a.mode)) throw new Error('mode is readonly or watched.')
      const had = findRepo(info, str(a.url))
      if (had) return { already: had }
      // Read only and not cloned here: mapped from its URL alone, pinned to its latest commit.
      if (mode(a.mode) === 'readonly' && !str(a.clone_path)) {
        let latest: { branch: string; sha: string } | undefined
        let why = ''
        try {
          latest = await ops.latestCommit(str(a.url), str(a.branch) || undefined)
        } catch (err) {
          why = (err as Error).message
        }
        const added = ops.addRepository({ url: str(a.url), name: str(a.name) || undefined, branch: str(a.branch) || undefined, mode: 'readonly', ...(latest ? { pin: latest.sha } : {}) })
        if (!latest) return { added, note: `${why} It's added without code: the map can still be built, but Floodlight can't read it (no repo_tree, read_file or live data).` }
        const code = await ops.codeOf(added.id)
        await ops.readNow()
        return { added, commit: latest.sha, branch: latest.branch, tree: treeOf(await filesAt(code.dir, code.sha), '', 1).slice(0, PAGE) }
      }
      return { added: ops.addRepository({ url: str(a.url), name: str(a.name) || undefined, branch: str(a.branch) || undefined, mode: mode(a.mode)!, clonePath: str(a.clone_path) || undefined }) }
    }
    case 'set_repository': {
      const r = repoOf(str(a.repo))
      if (a.mode !== undefined && !mode(a.mode)) throw new Error('mode is readonly or watched.')
      return {
        updated: ops.setRepository(r.id, {
          ...(str(a.name) ? { name: str(a.name) } : {}),
          ...(a.branch !== undefined ? { branch: str(a.branch) || null } : {}),
          ...(mode(a.mode) ? { mode: mode(a.mode) } : {}),
          ...(a.clone_path !== undefined ? { clonePath: str(a.clone_path) || null } : {})
        })
      }
    }
    case 'record_read': {
      const r = repoOf(str(a.repo))
      if (r.mode !== 'readonly') throw new Error(`${r.name} is watched: its structure is the file in the repo. Use open_pull_request.`)
      if (!/^[0-9a-f]{7,40}$/i.test(str(a.commit))) throw new Error('Give the commit as a hash (git rev-parse HEAD).')
      ops.recordRead(r.id, str(a.commit))
      return { recorded: { repo: r.id, commit: str(a.commit) } }
    }
    case 'save_changes': {
      const out = ops.saveChanges(str(a.note) || 'Changes from Claude')
      if ('conflict' in out) throw new Error('Not saved: the workspace file changed on another device since it was loaded. The person chooses which to keep in the app; your changes are kept until then.')
      return out
    }
    case 'open_pull_request': {
      const r = repoOf(str(a.repo))
      if (r.mode !== 'watched') throw new Error(`${r.name} is read only: nothing is written to it. Its structure is the snapshot in the workspace.`)
      if (!r.pendingChange) return { nothing: `No changes to ${r.name}'s structure on this device.` }
      const url = await ops.openPullRequest(r.id, str(a.title) || undefined, str(a.body) || undefined)
      return { pullRequest: url }
    }
  }
  throw new Error(`No tool "${name}".`)
}
