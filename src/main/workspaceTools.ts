import skill from '../../resources/skills/floodlight-mapping/SKILL.md?raw'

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
  addRepository(r: { url: string; name?: string; branch?: string; mode: 'watched' | 'readonly'; clonePath?: string }): RepoInfo
  setRepository(id: string, patch: { name?: string; branch?: string | null; mode?: 'watched' | 'readonly'; clonePath?: string | null }): RepoInfo
  recordRead(repo: string, commit: string): void
  saveChanges(note: string): { saved: number } | { conflict: true } | { unchanged: true }
  openPullRequest(repo: string, title?: string, body?: string): Promise<string>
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
    name: 'get_settings',
    description: "The open workspace (its file and version), its repos (id, URL, branch, mode, whether it's cloned on this device and where, the commit its structure was mapped from), environments, and the other workspaces this device knows.",
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'create_workspace',
    description: "Make a new workspace file and open it. Only when the person said to, and where: the file is theirs (it can sit in a synced folder to share with a small team).",
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, file: { type: 'string', description: 'Full path of the .floodlight.json file. Default: Documents\\Floodlight\\<name>.floodlight.json.' } }, required: ['name'] }
  },
  {
    name: 'add_repository',
    description: "Add a repo to the open workspace (then map it: get_guidance { task: 'add_repository' }). Read only unless the person wants it watched.",
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Where it is cloned from, e.g. https://github.com/acme/billing.' },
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

export async function callWorkspaceTool(ops: WorkspaceOps, name: string, a: Args): Promise<unknown> {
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
    case 'create_workspace': {
      if (!str(a.name)) throw new Error('Give the workspace a name.')
      return { created: ops.createWorkspace(str(a.name), str(a.file) || undefined) }
    }
    case 'add_repository': {
      if (!info.workspace) throw new Error('No workspace is open. The person can make one in the app, or create_workspace.')
      if (!str(a.url)) throw new Error('Give the repo URL.')
      if (!mode(a.mode)) throw new Error('mode is readonly or watched.')
      const had = findRepo(info, str(a.url))
      if (had) return { already: had }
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
