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
// Short prefixes used on node cards: u520 s179 r16.
export const KIND_SHORT: Record<Kind, string> = { unit: 'u', smoke: 's', regression: 'r', e2e: 'e', tooling: 't' }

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
  group?: string // dashed group label, e.g. "Control Plane · Vercel"
  path?: string // where it lives in the repo, e.g. apps/orchestrator
  blurb?: string
  tests: Counts // test counts by kind
  files?: Counts // test files by kind
  reach?: Reach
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

export interface Edge {
  from: string
  to: string
  label?: string
  mocked?: boolean // a dashed blue line: the hop is mocked in tests
}

// A static parse of a repo: which tests exist and where. No tests are run to make one.
export interface Snapshot {
  repo: string // display name
  repoPath?: string // absolute path on this machine; absent for the sample
  branch?: string
  commit?: string
  takenAt: number
  sample?: boolean
  surfaces: Surface[]
  edges: Edge[]
  gaps: Gap[]
}

// Change in test counts between the previous snapshot and this one, by surface.
export type Drift = Record<string, Counts>

export interface Settings {
  repoPath: string | null
  runTarget: 'local' | 'uat'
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
  pickRepo(): Promise<string | null>
  getSnapshot(): Promise<{ snapshot: Snapshot; drift: Drift | null }>
  refreshSnapshot(): Promise<{ snapshot: Snapshot; drift: Drift | null } | { error: string }>
  getUpdateState(): Promise<UpdateState>
  onUpdateState(cb: (s: UpdateState) => void): () => void
  checkForUpdates(): Promise<UpdateState>
  installUpdate(): Promise<void>
  openExternal(url: string): Promise<void>
}

export const total = (c: Counts): number => Object.values(c).reduce((a, b) => a + (b ?? 0), 0)
export const kindsCovered = (c: Counts): number => (['unit', 'smoke', 'regression', 'e2e'] as Kind[]).filter((k) => (c[k] ?? 0) > 0).length
