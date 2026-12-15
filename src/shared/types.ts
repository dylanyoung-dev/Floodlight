import type { Deployment } from './deployments'
import type { NodeSchema, SchemaSummary } from './schema'
import type { SavedFlow } from './flows'
import type { ConnectionStatus, ExtensionId, Finding, NodeExtensions, ResourceRef, SnapshotExtensions, TestFramework } from './extensions'
import type { Environment } from './environments'
// Types shared by the main process, the preload bridge and the renderer.

// The kinds of test Floodlight counts. "tooling" is tests of the factory itself (CI scripts, hooks).
export const KINDS = ['unit', 'smoke', 'regression', 'e2e', 'tooling'] as const
export type Kind = (typeof KINDS)[number]
export const KIND_LABEL: Record<Kind, string> = {
  unit: 'Unit',
  smoke: 'Smoke',
  regression: 'Regression',
  e2e: 'E2E',
  tooling: 'Tooling'
}

export type Counts = Partial<Record<Kind, number>>

// How a surface's dependency is exercised in tests: called for real, or mocked.
export interface Reach {
  real?: number // test files that hit it for real
  mocked?: number // test files that mock it
}

// One box on the map: an app, service, datastore or package.
export interface Surface {
  id: string
  name: string
  layer: LayerId
  audience?: Audience
  group?: string // dashed group label, e.g. "Control Plane · Vercel"
  path?: string // where it lives in the repo, e.g. apps/orchestrator
  blurb?: string
  tech?: Tech // what it is, as chosen in the section's configuration
  techGuess?: Tech // what the read thinks it is: offered in the configuration, never applied by itself
  ext?: NodeExtensions // what each extension knows about it (tests, later cost…), under the extension's name
}

// One test, by name: what the Specs page lists.
export interface TestCase {
  name: string
  suite?: string // enclosing describe titles, joined with " › "
  file: string
  line: number
  kind: Kind
  section: string // the section the file counts toward
  skip?: boolean
  framework?: TestFramework // the extension that found it
}

export interface Spec {
  path: string
  kind: Kind
  tests: number
}

// The horizontal bands of the map, public on top, internal below.
export type LayerId = 'public' | 'interfaces' | 'internal' | 'data' | 'outside' | 'shared' | 'tooling'
export interface Layer {
  id: LayerId
  label: string
  compact?: boolean // a row of small chips instead of full cards
}
export const LAYERS: Layer[] = [
  { id: 'public', label: 'Public surfaces' },
  { id: 'interfaces', label: 'Public interfaces' },
  { id: 'internal', label: 'Internal services' },
  { id: 'data', label: 'Datastores' },
  { id: 'outside', label: 'Outside services · unit tests only, never called for real', compact: true },
  { id: 'shared', label: 'Shared packages', compact: true },
  { id: 'tooling', label: 'Factory tooling', compact: true }
]

// What a link is, set by hand (or by Claude over MCP): how one node reaches the other, and when.
export type LinkKind = 'api' | 'webhook' | 'event' | 'queue' | 'stream' | 'database' | 'storage' | 'job' | 'sdk'
export type LinkTiming = 'realtime' | 'async' | 'batch'
// (An API or a webhook describes its routes as an OpenAPI-style spec instead of a list.)
export const LINK_KINDS: { id: LinkKind; label: string; timing: LinkTiming; endpoints?: string; example?: string; spec?: boolean }[] = [
  { id: 'api', label: 'API', timing: 'realtime', endpoints: 'Routes', spec: true },
  { id: 'webhook', label: 'Webhook', timing: 'realtime', endpoints: 'Endpoints', spec: true },
  { id: 'event', label: 'Event', timing: 'async', endpoints: 'Events', example: 'profile.updated' },
  { id: 'queue', label: 'Queue', timing: 'async', endpoints: 'Queues or messages', example: 'traits-queue' },
  { id: 'stream', label: 'Stream', timing: 'async', endpoints: 'Streams', example: 'events-firehose' },
  { id: 'database', label: 'Database', timing: 'realtime', endpoints: 'Tables', example: 'profiles' },
  { id: 'storage', label: 'Storage', timing: 'async', endpoints: 'Buckets or paths', example: 's3://lake/raw/' },
  { id: 'job', label: 'Scheduled job', timing: 'batch', endpoints: 'Jobs', example: 'nightly-rollup' },
  { id: 'sdk', label: 'SDK / library', timing: 'realtime', endpoints: 'Calls', example: 'track()' }
]
export const LINK_TIMINGS: { id: LinkTiming; label: string; hint: string }[] = [
  { id: 'realtime', label: 'Real time', hint: 'request and response: the caller waits' },
  { id: 'async', label: 'Async', hint: 'soon after, through an event, a queue or a stream' },
  { id: 'batch', label: 'Batch', hint: 'on a schedule, in bulk: jobs, sweeps, nightly runs' }
]
// Its timing: set by hand, or what its kind implies.
export const timingOf = (e: Pick<Edge, 'kind' | 'timing'>): { timing?: LinkTiming; implied: boolean } =>
  e.timing ? { timing: e.timing, implied: false } : { timing: LINK_KINDS.find((k) => k.id === e.kind)?.timing, implied: true }

export interface Edge {
  from: string
  to: string
  label?: string
  kind?: LinkKind // how: an API call, an event, a queue, a scheduled job…
  timing?: LinkTiming // when: real time, async or batch (else what its kind implies)
  spec?: string // an API's or a webhook's routes, as OpenAPI-style YAML (paths:, see shared/openapi.ts)
  endpoints?: string[] // what else it uses: events, queues, tables, buckets…
  schedule?: string // for batch: "every 5 minutes", "cron(0 2 * * ? *)"
  notes?: string
  mocked?: boolean // a dashed blue line: the hop is mocked in tests
  auto?: boolean // drawn by Floodlight from which tests use which datastore, not by the person
  real?: number // test files that use it for real
  mockedFiles?: number // test files that mock it
  basis?: 'code' | 'inferred' | 'hand' // read from code, inferred, or added by hand
  evidence?: string[] // the files that show it
  notIn?: string[] // environments this line isn't in (ids)
}

export const LAYER_NAME: Record<LayerId, string> = {
  public: 'Public surface',
  interfaces: 'Public interface',
  internal: 'Internal service',
  data: 'Datastore',
  outside: 'Outside service',
  shared: 'Shared package',
  tooling: 'Tooling'
}

// ---- projects ----
// A project is what Floodlight maps: one or more repos (each a folder on this machine with a name and a
// git remote) and how to read them. Today a project is one repo, usually a monorepo; the format already
// holds a list so a project can span several repos later. Each project's configuration is a JSON file kept by Floodlight
// (%APPDATA%\floodlight\projects\<id>\config.json), never written into the repo.

// Who reaches a public section; the map groups the top row by it.
export type Audience = 'team' | 'public' | 'customers' | 'ai'
export const AUDIENCES: { id: Audience; label: string; hint: string }[] = [
  { id: 'team', label: 'Your team', hint: 'signs in' },
  { id: 'public', label: 'The public', hint: 'no sign-in' },
  { id: 'customers', label: 'Customer sites', hint: 'their pages and visitors' },
  { id: 'ai', label: 'AI assistants', hint: 'connect over MCP' }
]

// A section of the platform: one box on the map, and which test files count toward it.
// What a section is: broad (type: "Web app", "Database") and specific (stack: "Next.js", "Neon").
export interface Tech {
  type?: string
  stack: string[]
}

// A node's place in the flow, set by hand: where requests start, what serves them, and where they end.
export type NodeRole = 'entry' | 'service' | 'end'
export const NODE_ROLES: { id: NodeRole; label: string; hint: string }[] = [
  { id: 'entry', label: 'Entry point', hint: 'where people, sites or other systems come in' },
  { id: 'service', label: 'Service', hint: 'does the work, used by others' },
  { id: 'end', label: 'End', hint: 'where things end up: data stores, outside services' }
]

// What a node is to the product, set by hand: part of it, an integration it offers its customers (a CMS
// it connects to, say), or code and tooling. The flow map shows the product; the rest on request.
export type NodeCategory = 'product' | 'integration' | 'code'
export const NODE_CATEGORIES: { id: NodeCategory; label: string; hint: string }[] = [
  { id: 'product', label: 'Product', hint: 'built into the platform and runs as part of it' },
  { id: 'integration', label: 'Integration', hint: 'a third-party service the product connects to for its customers, e.g. a CMS' },
  { id: 'code', label: 'Code & tooling', hint: 'shared libraries, test suites, scripts: part of the code, not the running system' }
]
// Set by hand, or code and tooling for the shared and tooling layers, else part of the product.
export const categoryOf = (c: { category?: NodeCategory; layer: LayerId }): NodeCategory => c.category ?? (c.layer === 'shared' || c.layer === 'tooling' ? 'code' : 'product')

// A CI/CD workflow (GitHub Actions), read from the repo: when it runs, its jobs, what it deploys, and
// the nodes it touches (its paths filters and working directories, matched to the nodes' folders).
export interface PipelineJob {
  id: string
  name: string
  needs: string[]
  deploys: string[] // where it ships to: Terraform, Cloudflare, Vercel, npm, AWS; or a preview (Vercel preview, Neon preview)
  calls?: string // another workflow it runs (uses: ./.github/workflows/x.yml)
}
export interface Pipeline {
  id: string // 'wf:' + repo + ':' + file
  repo: string
  file: string // .github/workflows/ci.yml
  name: string
  triggers: string[] // e.g. "Pull request → main, releases/**", "Manual", "Schedule"
  paths: string[] // the paths filters it runs on (exclusions start with !)
  jobs: PipelineJob[]
  deploys: string[] // every job's, together
  touches: string[] // node ids
  everything: boolean // runs on any change (no paths filter, nothing narrower found)
  kind: 'deploy' | 'checks' | 'manual' // deploys something; runs checks on PRs or pushes; manual or scheduled only
  deployments?: string[] // the deployments it ships (ids), as stated (PipelineNote)
  environments?: string[] // the environments it ships to (ids), as stated
  notes?: string
  stated?: boolean // added by hand or by Claude, with no workflow file (a host's own git integration, say)
}

// What's said about a pipeline beyond its workflow file: which deployments it ships to which environments,
// and the nodes it touches (replacing what the file's filters showed). With an id no workflow has
// (wf:<name>), it's a pipeline of its own: one a host runs from its git integration, with no file in the repo.
export interface PipelineNote {
  id: string // a workflow's id (wf:repo:file), or wf:<name> for one of its own
  name?: string // for one of its own
  repo?: string
  trigger?: string // for one of its own: "Push → main", "Pull request"
  deployments?: string[]
  environments?: string[]
  nodes?: string[]
  notes?: string
}

// A rule for finding a web app's pages by its files, written by Claude after reading the code, for a
// framework Floodlight has no reader of its own for (or to correct one). Each file matching `files` under
// `root` is a route: its path under root, without the extension; "index", "page" and "route" files are
// their folder; [id] and $id are :id; [...x] is *; (group) folders add nothing.
export interface RouteRule {
  files: string // a glob, from the repo's root: "web/src/pages/**/*.vue"
  root: string // the folder that's the site's "/": "web/src/pages"
  kind?: 'page' | 'api' // page when absent
  prefix?: string // put before each route: "/api"
}

export interface SectionConfig {
  id: string
  name: string
  layer: LayerId
  enabled: boolean // false: found in the repo but not on the map until turned on
  source: 'detected' | 'user'
  note?: string // what detection found, e.g. "feature folder in Orchestrator"
  category?: NodeCategory // set by hand: part of the product, an integration, or code and tooling
  role?: NodeRole // set by hand: where it sits in the flow view (entry points first, ends last)
  audience?: Audience // public sections: who reaches it
  blurb?: string // one line shown when it's selected
  group?: string
  repo?: string // which of the project's repos the paths are in; the first repo when absent
  // Test files under these folders belong to this section. Each file goes to the deepest match.
  paths?: string[]
  // Or: test files that import any of these modules (counted in addition to their folder's section).
  // A file that vi.mock()s / jest.mock()s the module counts as mocked, otherwise as real.
  imports?: string[]
  routes?: RouteRule[] // Pages: where its pages are, as Claude worked out from the code (any framework)
  // What it is: a type and the services it's built on, picked in Project configuration. The map shows
  // icons for these. The read suggests some (Surface.techGuess) but never sets them.
  tech?: Tech
  basis?: 'code' | 'inferred' | 'hand' // read from code, inferred by whoever mapped it, or added by hand
  evidence?: string[] // the files that show it, repo-relative
  // What it is in outside services: its Sentry project, later its AWS resources. The extensions that read
  // those services find its numbers through these. Kept in the workspace, the same for everyone.
  resources?: ResourceRef[]
  notIn?: string[] // environments it isn't deployed in (ids): gone from their flow
  urls?: Record<string, string> // its own address in each environment (by id), when it isn't its deployment's: where Screenshots opens its pages
  deployments?: string[] // the deployments it ships in (ids, ProjectConfig.deployments); a shared package can be in several
  urlPath?: string // its path under its deployment's address ("/api"), when it has one
}

// Test files under a folder are of this kind. Detected from Playwright projects. Deepest folder wins;
// files no rule covers get their kind from the folder name.
export interface KindRule {
  path: string
  kind: Kind
  source?: string // where it came from, e.g. 'Playwright project "regression"'
  section?: string // count these tests toward this section instead of their folder's
  repo?: string // which of the project's repos; the first repo when absent
}

export interface GitInfo {
  remote?: string // e.g. https://github.com/org/repo.git
  branch?: string // the branch Floodlight reads; empty means whatever is checked out
}

// One repo in a project (a workspace's repo, as this device sees it: see shared/workspace.ts).
export interface RepoRef {
  id: string // stable within the project, e.g. "main"
  name: string // e.g. "AmplifyUp monorepo"
  path: string // where it's cloned on this device; '' when it isn't
  git: GitInfo
  url?: string // identifies it on every device (git.remote)
  mode?: 'watched' | 'readonly' // watched: its structure is a file in the repo; read only: a snapshot in the workspace
  file?: string // watched: the structure file's path in the repo
  available?: boolean // cloned on this device: what needs the code (tests, coverage, refresh) can run
  mapped?: boolean // its structure is here (mapped, or the file read)
  commit?: string // the commit its structure was mapped from
  pin?: string // read at this commit, from Floodlight's own copy (fetched on each device that can reach it)
}

export interface ProjectConfig {
  version: 2
  id: string
  name: string
  repos: RepoRef[] // one for now: the first is the one Floodlight reads
  sections: SectionConfig[]
  kindRules: KindRule[]
  edges: Edge[]
  extensions?: { off?: ExtensionId[]; on?: ExtensionId[] } // turned off (never a required one), and turned on (one that's off by default)
  environments?: Environment[] // top of the stack (Production) first; see shared/environments.ts
  deployments?: Deployment[] // what's built and shipped as a unit (see shared/deployments.ts)
  pipelines?: PipelineNote[] // what's said about the CI/CD beyond its workflow files (see main/pipelines.ts)
  createdAt: number
  detectedAt?: number
  savedAt?: number
}

// The map as the person arranged it. Kept beside the configuration in layout.json, so moving things on
// the map never starts a new read. Positions are per view: 'reach' and 'layer' (the two ways of grouping)
// and 'inside:<id>' (a section's own map).
export interface MapLayout {
  views: Record<string, MapView>
  groups: MapGroup[] // groups the person added
  members: Record<string, string> // section id → the added group it sits in
  hidden: string[] // Floodlight's own lines the person hid, as "from>to"
}
export interface MapView {
  groups: Record<string, { x: number; y: number; w?: number; h?: number }> // by group id
  cards: Record<string, { x: number; y: number }> // by section id, relative to the card's group
}
export interface MapGroup {
  id: string
  label: string
  hint?: string
}
export const emptyLayout = (): MapLayout => ({ views: {}, groups: [], members: {}, hidden: [] })

export interface ProjectSummary {
  id: string
  name: string
  path: string // the workspace file
  favorite?: boolean // starred on this device: shown in the sidebar first
  missing?: boolean // its workspace file isn't there on this device
  stats?: { nodes: number; repos: number; lines: number; savedAt?: number } // from this device's last read, else the file
}

// What Floodlight can tell about a folder before it becomes a project.
export interface FolderInfo {
  path: string
  name: string // suggested project name
  isGitRepo: boolean
  git: GitInfo
  existingId?: string // already a project
}

// A static parse of a repo: which tests exist and where. No tests are run to make one.
export interface Snapshot {
  project?: string // project id
  repo: string // display name
  repoPath: string // absolute path on this machine
  branch?: string
  commit?: string // short
  sha?: string // the full commit read
  via?: 'remote' | 'local' | 'folder' | 'none' // read from the remote's branch, the local branch, the folder on disk, or no code (not cloned here)
  configSig?: string // the structure it was read with: a new one means read again
  repoShas?: Record<string, string> // each repo's commit read
  version?: number // the scanner that made it (SCAN_VERSION)
  takenAt: number
  surfaces: Surface[]
  // What's inside each section on the map: its smaller sections (feature folders, route groups, single
  // Lambdas) that aren't on the map themselves, each counted on its own. Keyed by the parent's id.
  children?: Record<string, Surface[]>
  edges: Edge[]
  ext?: SnapshotExtensions // each extension's data on the whole read (every test by name…)
  findings: Finding[] // what's worth acting on, from every extension (the Gaps page)
}

// What the branch watcher is doing, for the top bar.
export interface WatchState {
  state: 'idle' | 'checking' | 'reading' | 'error'
  branch?: string
  via?: 'remote' | 'local' | 'folder' | 'none'
  sha?: string // the commit last read
  checkedAt?: number
  note?: string // e.g. why it's following the local branch instead of the remote
  error?: string
}

// Change in test counts between the previous snapshot and this one, by surface.
export type Drift = Record<string, Counts>

// General settings: the same for every project.
// This device's own settings (personal: never in a workspace file).
export interface Settings {
  activeProject: string | null // the open workspace's id
  runTarget: 'local' | 'uat'
  mcp: { enabled: boolean } // this machine: Claude can read and change the map's groups and nodes (local only)
  workspaces: WorkspaceRef[] // the workspace files this device knows
  clones: Record<string, string> // where each repo is cloned on this device, by repo (see repoKey)
  environment: string // which environment's live data to show
  device: string // this device's name, recorded with each workspace version it saves
  apiKey: boolean // an API key is stored (encrypted, on this device), for a built-in agent later
  theme: Theme // this device's look
}
export type Theme = 'dark' | 'light' | 'system'
export interface WorkspaceRef {
  id: string
  name: string
  file: string
  favorite?: boolean // starred on this device
}

// A mapping task handed to Claude: the prompt, and whether Claude Code was started with it.
export interface Handoff {
  prompt: string
  launched: boolean
  error?: string
}
export interface RepoInfoView {
  id: string
  name: string
  url: string
  branch?: string
  mode: 'watched' | 'readonly'
  file?: string
  clonedHere: string | null
  pin?: string // read from its URL alone, at this commit
  copy?: boolean // Floodlight's copy of it is on this device
  mappedFrom?: string
  mapped: boolean
  nodes: number
  pendingChange?: boolean
}
export interface WorkspaceInfoView {
  workspace: { id: string; name: string; file: string; version: number; unsaved: boolean } | null
  repos: RepoInfoView[]
  environments: { id: string; name: string }[]
  device: string
  knownWorkspaces: WorkspaceRef[]
}

// The open workspace file: where it is, which version is loaded, unsaved changes, and a conflict when the
// file changed since it was loaded.
export interface WorkspaceState {
  id: string
  file: string
  version: number
  savedAt: number
  savedBy: string
  unsaved: boolean
  missing?: boolean // the file isn't there (moved, or not synced yet)
  conflict?: { version: number; savedAt: number; savedBy: string; note?: string; theirs: string[]; mine: string[] }
  history: { version: number; savedAt: number; savedBy: string; note?: string; changed: string[] }[]
}

// Claude and Floodlight's MCP server: whether it runs, and whether each Claude has it.
export type ClaudeLink = 'missing' | 'added' | 'outdated' | 'unavailable'
export interface McpInfo {
  enabled: boolean
  running: boolean
  links: { code: ClaudeLink; desktop: ClaudeLink; desktopConfig: string | null }
  codeCommand: string // to run by hand
  desktopEntry: string // to paste into mcpServers by hand
}

export interface UpdateState {
  status: 'dev' | 'idle' | 'checking' | 'downloading' | 'ready' | 'error'
  version: string // the version running now
  available?: string // the version being downloaded or ready to install
  percent?: number
  checkedAt?: number
  error?: string
}

// Sentry on this device: connected or not, and to what. The token stays in the main process.
export type SentryStatus = { connected: false } | { connected: true; org: string; url: string; projects?: number }
export interface SentryProjectRef {
  slug: string
  name: string
  platform?: string
}

export interface FloodlightApi {
  getSettings(): Promise<Settings>
  saveSettings(update: Partial<Settings>): Promise<Settings>
  openDataFolder(): Promise<void>

  listProjects(): Promise<ProjectSummary[]>
  // a saved flow as a JPEG (that part of the window), or a one-page PDF with its title, summary and steps
  exportFlow(x: { format: 'jpeg' | 'pdf'; rect: { x: number; y: number; width: number; height: number }; title: string; summary?: string; steps: string[]; workspace?: string }): Promise<{ file: string } | { canceled: true } | { error: string }>
  favoriteWorkspace(id: string, on: boolean): Promise<ProjectSummary[] | { error: string }> // star it (up to 5): it shows in the sidebar
  getProject(): Promise<ProjectConfig | null> // the active project
  setActiveProject(id: string): Promise<ProjectConfig | null>
  pickFolder(): Promise<FolderInfo | null>
  saveProject(config: ProjectConfig): Promise<{ ok: true; config: ProjectConfig } | { error: string }>
  saveProjectJson(json: string): Promise<{ ok: true; config: ProjectConfig } | { error: string }>
  deleteProject(id: string): Promise<void>
  destroyWorkspace(id: string): Promise<{ ok: true; note?: string; error?: string } | { error: string }> // forget it on this device and delete its file
  openProjectFile(): Promise<void> // config.json in the default editor
  getLayout(): Promise<MapLayout> // the active project's map layout
  saveLayout(layout: MapLayout): Promise<void>
  onProject(cb: (c: ProjectConfig) => void): () => void // the configuration changed outside the window (Claude, over MCP)
  onLayout(cb: (l: MapLayout) => void): () => void // likewise the map layout
  setApiKey(key: string | null): Promise<Settings> // stored encrypted on this device, for a built-in agent later
  sentryStatus(): Promise<SentryStatus>
  // A plugin's connection on this device, from the fields it declares; checked before it's kept. Secret
  // fields never come back.
  connectionStatus(id: string): Promise<ConnectionStatus>
  connect(id: string, values: Record<string, string>): Promise<ConnectionStatus | { error: string }>
  disconnect(id: string): Promise<ConnectionStatus>
  onOpenConfigure(cb: (plugin: string) => void): () => void // Claude asked for a plugin's connection: show its Configure
  onConnectionsChanged(cb: (id: string) => void): () => void // connected on Floodlight's page
  sentryProjects(): Promise<SentryProjectRef[] | { error: string }>
  refreshServices(): Promise<void> // read cost, performance and errors again now
  takeScreenshots(node: string): Promise<{ node: string; taken: number; failed: { route: string; error: string }[] } | { error: string }>
  screenshotImage(key: string): Promise<string | null> // a data: URL
  screenshotSignIn(node: string): Promise<void> // a window to sign in to the app; resolves when it's closed
  screenshotSignOut(): Promise<void>
  onShotsProgress(cb: (p: { node: string; done: number; of: number }) => void): () => void

  // The open workspace (its file, versions, conflicts) and its repos. The project above is it, composed.
  getWorkspaceState(): Promise<WorkspaceState | null>
  onWorkspace(cb: (s: WorkspaceState | null) => void): () => void
  getWorkspaceInfo(): Promise<WorkspaceInfoView>
  saveWorkspace(): Promise<unknown> // now, rather than after a quiet spell
  resolveConflict(take: 'theirs' | 'mine'): Promise<void>
  restoreVersion(version: number): Promise<{ ok: true } | { error: string }>
  pickWorkspaceFile(kind: 'save' | 'open', name?: string): Promise<string | null>
  createWorkspace(name: string, file?: string): Promise<{ id: string; file: string } | { error: string }>
  openWorkspace(file: string): Promise<WorkspaceRef | { error: string }>
  moveWorkspace(file: string): Promise<{ ok: true } | { error: string }>
  locateWorkspace(file: string): Promise<{ ok: true } | { error: string }> // the file is somewhere else on this device
  pinLatest(id: string): Promise<RepoInfoView | { error: string }> // read it from its URL, at its branch's latest commit
  connectRepo(repo: { url: string; name?: string; branch?: string; mode: 'watched' | 'readonly'; clonePath?: string; fromUrl?: boolean }, launch: boolean): Promise<Handoff & { repo: RepoInfoView } | { error: string }>
  updateRepo(id: string, patch: { name?: string; branch?: string | null; mode?: 'watched' | 'readonly'; clonePath?: string | null; pin?: null }): Promise<RepoInfoView | { error: string }>
  removeRepo(id: string): Promise<unknown>
  handoff(task: 'onboard' | 'add_repository' | 'refresh', repo: string | undefined, launch: boolean): Promise<Handoff> // a mapping task, to Claude
  structureHistory(repo: string): Promise<{ sha: string; at: number; author: string; subject: string }[] | { error: string }> // a watched repo's structure file
  viewStructure(repo: string, sha: string | null): Promise<{ ok: true } | { error: string }> // null: back to the latest
  openStructurePr(repo: string): Promise<{ url: string } | { error: string }>
  dropPending(repo: string): Promise<void>
  getMcpInfo(): Promise<McpInfo> // Claude's MCP setup
  linkClaude(target: 'code' | 'desktop', remove?: boolean): Promise<McpInfo & { error?: string }> // add Floodlight to (or take it out of) Claude Code or Claude Desktop
  openClaudeDesktopConfig(): Promise<void>

  getSnapshot(): Promise<{ snapshot: Snapshot | null; drift: Drift | null }> // the active project's latest read
  checkNow(): Promise<void> // ask the remote for the branch's latest commit now; reads it if it's new
  getWatchState(): Promise<WatchState>
  onWatchState(cb: (s: WatchState) => void): () => void
  onSnapshot(cb: (r: { snapshot: Snapshot; drift: Drift | null }) => void): () => void // a new read of the active project

  getUpdateState(): Promise<UpdateState>
  onUpdateState(cb: (s: UpdateState) => void): () => void
  checkForUpdates(): Promise<UpdateState>
  installUpdate(): Promise<void>
  openExternal(url: string): Promise<void>
  getPipelines(): Promise<Pipeline[]>
  getSchemas(): Promise<SchemaSummary[]> // which nodes have a schema
  getSchema(node: string): Promise<NodeSchema | null>
  onSchema(cb: (node: string) => void): () => void // a node's schema changed (Claude, over MCP)
  getFlows(): Promise<SavedFlow[]> // the saved flows (Claude makes them over MCP)
  deleteFlow(id: string): Promise<boolean>
  favoriteFlow(id: string, on: boolean): Promise<boolean> // star it on the Saved flows page
  getDraftFlow(): Promise<SavedFlow | null> // the flow Claude showed on the fly (show_flow), not saved
  saveDraftFlow(): Promise<string | null> // saves it; its new id
  discardDraftFlow(): Promise<void>
  onFlows(cb: (id: string) => void): () => void // a flow was saved, starred or deleted ("draft": the one shown on the fly)
}

export const total = (c: Counts): number => Object.values(c).reduce((a, b) => a + (b ?? 0), 0)
export const kindsCovered = (c: Counts): number => (['unit', 'smoke', 'regression', 'e2e'] as Kind[]).filter((k) => (c[k] ?? 0) > 0).length

// The types and services a section can be, for the picker in Project configuration.
export const TECH_TYPES = ['Web app', 'Website', 'API', 'API routes', 'Worker', 'Functions', 'MCP server', 'Library', 'Database', 'Big data', 'Storage', 'Cache', 'Queue', 'Email', 'Auth', 'AI', 'CMS', 'Payments', 'Monitoring', 'Keys', 'Test suite', 'Lint rules'] as const
export const TECH_SERVICES: { group: string; items: string[] }[] = [
  { group: 'Frameworks', items: ['Next.js', 'React', 'Vite', 'Remix', 'Astro', 'Nuxt', 'SvelteKit', 'Hono', 'Express', 'Fastify', 'Playwright'] },
  { group: 'Cloudflare', items: ['Cloudflare', 'Cloudflare Workers'] },
  { group: 'AWS', items: ['AWS', 'AWS Lambda', 'DynamoDB', 'S3', 'SES', 'KMS', 'RDS', 'SQS', 'SNS'] },
  { group: 'Azure', items: ['Azure', 'Azure Functions', 'App Service', 'Static Web Apps', 'Container Apps', 'AKS', 'Azure SQL', 'Cosmos DB', 'Azure Database for PostgreSQL', 'Azure Cache for Redis', 'Blob Storage', 'Service Bus', 'Event Grid', 'Event Hubs', 'Key Vault', 'Azure OpenAI', 'API Management', 'Front Door', 'Application Insights', 'Logic Apps'] },
  { group: 'Google Cloud', items: ['Google Cloud', 'Cloud Run', 'Cloud Functions', 'App Engine', 'GKE', 'Compute Engine', 'Cloud SQL', 'Firestore', 'Cloud Spanner', 'Bigtable', 'BigQuery', 'Cloud Storage', 'Pub/Sub', 'Memorystore', 'Secret Manager', 'Cloud KMS', 'Vertex AI', 'Cloud Tasks', 'Cloud Scheduler', 'Firebase'] },
  { group: 'Data', items: ['Postgres', 'Neon', 'Supabase', 'PlanetScale', 'Redis'] },
  { group: 'Hosts', items: ['Vercel', 'Netlify', 'Fly.io', 'Render'] },
  { group: 'Services', items: ['Clerk', 'Anthropic', 'OpenAI', 'AI SDK', 'Sanity', 'Stripe', 'Sentry'] }
]
