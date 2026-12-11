import type { NodeSchema, SchemaSummary } from './schema'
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
  tests: Counts // test counts by kind
  files?: Counts // test files by kind
  reach?: Reach
  tech?: Tech // what it is, as chosen in the section's configuration
  techGuess?: Tech // what the read thinks it is: offered in the configuration, never applied by itself
  // Potential coverage: the section's source files, and how many a test reaches (imports or is named after).
  coverage?: { files: number; tested: number; untested?: string[] }
  features?: Feature[]
  specs?: Spec[]
  gaps?: Gap[]
}

export interface Feature {
  name: string
  unit: number
  smoke: number | 'stub'
  regression: number
  screens: number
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
}

export interface Spec {
  path: string
  kind: Kind
  tests: number
}

export interface Gap {
  text: string
  missing: number
  of: number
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
  // What it is: a type and the services it's built on, picked in Project configuration. The map shows
  // icons for these. The read suggests some (Surface.techGuess) but never sets them.
  tech?: Tech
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

// One repo in a project.
export interface RepoRef {
  id: string // stable within the project, e.g. "main"
  name: string // e.g. "AmplifyUp monorepo"
  path: string // the folder on this machine
  git: GitInfo
}

export interface ProjectConfig {
  version: 2
  id: string
  name: string
  repos: RepoRef[] // one for now: the first is the one Floodlight reads
  sections: SectionConfig[]
  kindRules: KindRule[]
  edges: Edge[]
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
  path: string // the first repo's folder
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
  via?: 'remote' | 'local' | 'folder' // read from the remote's branch, the local branch, or the folder on disk
  version?: number // the scanner that made it (SCAN_VERSION)
  tests?: TestCase[] // every test found, by name
  takenAt: number
  surfaces: Surface[]
  // What's inside each section on the map: its smaller sections (feature folders, route groups, single
  // Lambdas) that aren't on the map themselves, each counted on its own. Keyed by the parent's id.
  children?: Record<string, Surface[]>
  edges: Edge[]
  gaps: Gap[]
}

// What the branch watcher is doing, for the top bar.
export interface WatchState {
  state: 'idle' | 'checking' | 'reading' | 'error'
  branch?: string
  via?: 'remote' | 'local' | 'folder'
  sha?: string // the commit last read
  checkedAt?: number
  note?: string // e.g. why it's following the local branch instead of the remote
  error?: string
}

// Change in test counts between the previous snapshot and this one, by surface.
export type Drift = Record<string, Counts>

// General settings: the same for every project.
export interface Settings {
  activeProject: string | null // project id
  runTarget: 'local' | 'uat'
  mcp: { enabled: boolean } // this machine: Claude can read and change the map's groups and nodes (local only)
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

export interface FloodlightApi {
  getSettings(): Promise<Settings>
  saveSettings(update: Partial<Settings>): Promise<Settings>
  openDataFolder(): Promise<void>

  listProjects(): Promise<ProjectSummary[]>
  getProject(): Promise<ProjectConfig | null> // the active project
  setActiveProject(id: string): Promise<ProjectConfig | null>
  pickFolder(): Promise<FolderInfo | null>
  createProject(input: { name: string; repo: Omit<RepoRef, 'id'> }): Promise<ProjectConfig | { error: string }> // detects sections, saves, makes it active
  detectProject(): Promise<ProjectConfig | { error: string }> // the active project with detection merged in, not saved
  saveProject(config: ProjectConfig): Promise<{ ok: true; config: ProjectConfig } | { error: string }>
  saveProjectJson(json: string): Promise<{ ok: true; config: ProjectConfig } | { error: string }>
  deleteProject(id: string): Promise<void>
  openProjectFile(): Promise<void> // config.json in the default editor
  getLayout(): Promise<MapLayout> // the active project's map layout
  saveLayout(layout: MapLayout): Promise<void>
  onProject(cb: (c: ProjectConfig) => void): () => void // the configuration changed outside the window (Claude, over MCP)
  onLayout(cb: (l: MapLayout) => void): () => void // likewise the map layout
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
}

export const total = (c: Counts): number => Object.values(c).reduce((a, b) => a + (b ?? 0), 0)
export const kindsCovered = (c: Counts): number => (['unit', 'smoke', 'regression', 'e2e'] as Kind[]).filter((k) => (c[k] ?? 0) > 0).length

// The types and services a section can be, for the picker in Project configuration.
export const TECH_TYPES = ['Web app', 'Website', 'API', 'API routes', 'Worker', 'Functions', 'MCP server', 'Library', 'Database', 'Big data', 'Storage', 'Cache', 'Queue', 'Email', 'Auth', 'AI', 'CMS', 'Payments', 'Monitoring', 'Keys', 'Test suite', 'Lint rules'] as const
export const TECH_SERVICES: { group: string; items: string[] }[] = [
  { group: 'Frameworks', items: ['Next.js', 'React', 'Vite', 'Remix', 'Astro', 'Nuxt', 'SvelteKit', 'Hono', 'Express', 'Fastify', 'Playwright'] },
  { group: 'Cloudflare', items: ['Cloudflare', 'Cloudflare Workers'] },
  { group: 'AWS', items: ['AWS', 'AWS Lambda', 'DynamoDB', 'S3', 'SES', 'KMS', 'RDS', 'SQS', 'SNS'] },
  { group: 'Data', items: ['Postgres', 'Neon', 'Supabase', 'PlanetScale', 'Redis'] },
  { group: 'Services', items: ['Clerk', 'Anthropic', 'OpenAI', 'AI SDK', 'Sanity', 'Stripe', 'Sentry'] }
]
