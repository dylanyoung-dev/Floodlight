import type { Counts, Reach, Spec, TestCase } from './types'

// Extensions: what Floodlight knows about each node, beyond the map itself, comes from one. Each adds
// its own data to the nodes under its own name (surface.ext.<id>), and may add findings, lines and a
// page. Some are required: others build on them (Code reads the repo for Testing and, later, Quality).
//
// Two ways one runs:
// - with each read of a commit ("read"): Code, Testing, Playwright, Vitest/Jest, later Code quality.
//   Cached with the read, the same for everyone on that commit.
// - on its own schedule, against an outside service ("schedule"): later Cost and Performance. They need
//   a time window, credentials (kept on the device, never in the workspace file) and, for each node, the
//   resources that are its (bindings below), which Claude can set.

export type ExtensionId = 'code' | 'testing' | 'playwright' | 'unit' | 'pages' | 'nextjs' | 'aspnet' | 'sitemap' | 'screenshots' | 'cost' | 'performance' | 'errors' | 'sentry'

export interface ExtensionMeta {
  id: ExtensionId
  name: string
  description: string
  required?: boolean // always on: others need it
  requires?: ExtensionId[] // what it builds on
  plugsInto?: ExtensionId // a base it adds to, as Playwright adds its tests to Testing
  runs: 'read' | 'schedule' | 'demand' // demand: when someone asks (Screenshots: a browser, page by page)
  offByDefault?: boolean // on only when a workspace turns it on
  sample?: boolean // shows made-up data: a mock of what it will be
  planned?: boolean // no real source yet: not offered, never runs (no made-up data in its place)
  category: ExtensionCategory // where it sits in the directory
  service?: string // the outside service it reads, connected on each device (Sentry)
  connection?: ConnectionSpec // what it needs to reach that service: until it's set on a device, it doesn't run there
}
// A connection to an outside service, set on each device and kept there encrypted. Fields marked secret
// never come back to the window.
export interface ConnectionSpec {
  id: string
  fields: { key: string; label: string; placeholder?: string; secret?: boolean; default?: string; optional?: boolean }[]
  help: string // where to get them
}
export interface ConnectionStatus {
  connected: boolean
  values?: Record<string, string> // the fields that aren't secret
  summary?: string // what it reaches: "acme · 12 projects"
}
export type ExtensionCategory = 'Foundation' | 'Testing' | 'Web' | 'Operations'
export const CATEGORIES: ExtensionCategory[] = ['Foundation', 'Testing', 'Web', 'Operations']

// In dependency order: an extension comes after what it requires.
export const EXTENSIONS: ExtensionMeta[] = [
  {
    id: 'code',
    category: 'Foundation',
    name: 'Code',
    description: 'Reads the repo: which source files belong to which node, imports and aliases, and what each node is built with.',
    required: true,
    runs: 'read'
  },
  {
    id: 'testing',
    category: 'Foundation',
    name: 'Testing',
    description: 'Test kinds, counts and coverage for each node, the lines drawn from what tests use, and the gaps. Test frameworks add their tests to it.',
    required: true,
    requires: ['code'],
    runs: 'read'
  },
  {
    id: 'playwright',
    category: 'Testing',
    name: 'Playwright',
    description: 'Playwright specs: smoke, regression and end-to-end, with kinds from the projects in playwright.config.',
    requires: ['testing'],
    plugsInto: 'testing',
    runs: 'read'
  },
  {
    id: 'unit',
    category: 'Testing',
    name: 'Vitest / Jest',
    description: 'Unit tests (*.test.ts), and what they import or mock.',
    requires: ['testing'],
    plugsInto: 'testing',
    runs: 'read'
  },
  {
    id: 'pages',
    category: 'Web',
    name: 'Pages',
    description: "A web app's pages and API routes, read from its code: what its inner view shows. Framework plugins find them.",
    requires: ['code'],
    runs: 'read'
  },
  {
    id: 'nextjs',
    category: 'Web',
    name: 'Next.js',
    description: 'Pages from the app/ and pages/ folders: route groups, dynamic and catch-all routes, route handlers as API routes, middleware.',
    requires: ['pages'],
    plugsInto: 'pages',
    runs: 'read'
  },
  {
    id: 'aspnet',
    category: 'Web',
    name: 'ASP.NET Core',
    description: 'Razor Pages (@page), Blazor components (@page "/…"), and MVC controllers and their actions; [ApiController] ones as API routes.',
    requires: ['pages'],
    plugsInto: 'pages',
    runs: 'read'
  },
  {
    id: 'sitemap',
    category: 'Web',
    name: 'Sitemap',
    description: "Any web app, whatever it's built with: the pages its sitemap.xml lists, and the ones Playwright specs visit.",
    requires: ['pages'],
    plugsInto: 'pages',
    runs: 'read'
  },
  {
    id: 'screenshots',
    category: 'Web',
    name: 'Screenshots',
    description: "What each page looks like in each environment: opened in a browser at the web app's address there, when you ask. Any language: it only needs the site running.",
    requires: ['pages'],
    runs: 'demand',
    offByDefault: true
  },
  {
    id: 'cost',
    category: 'Operations',
    name: 'Cost',
    description: 'What each node costs to run, from the cloud bills (AWS, Cloudflare, Vercel) and the services it pays for, over the last 30 days.',
    runs: 'schedule',
    offByDefault: true,
    planned: true
  },
  {
    id: 'performance',
    category: 'Operations',
    name: 'Performance',
    description: 'How fast each node answers (p50, p95, p99), how busy it is, and how long each call between nodes takes, from monitoring.',
    runs: 'schedule',
    offByDefault: true,
    planned: true
  },
  {
    id: 'errors',
    category: 'Operations',
    name: 'Errors',
    description: 'What fails in each node: errors and crashes, the issues behind them, and who they reach. Error trackers plug into it (Sentry; CloudWatch and Datadog later); with none, it shows sample data.',
    runs: 'schedule',
    offByDefault: true,
    sample: true
  },
  {
    id: 'sentry',
    category: 'Operations',
    service: 'Sentry',
    connection: {
      id: 'sentry',
      fields: [
        { key: 'org', label: 'Organization', placeholder: 'Its slug, e.g. acme' },
        { key: 'url', label: 'Address', default: 'https://sentry.io', placeholder: 'https://sentry.io (EU: https://de.sentry.io)' },
        { key: 'token', label: 'Auth token', secret: true, placeholder: 'With org:read, project:read and event:read' }
      ],
      help: 'Make a token in Sentry under Settings → Developer Settings → Personal Tokens, with org:read, project:read and event:read. It is checked before it is kept, and stays on this device, encrypted.'
    },
    name: 'Sentry',
    description: "Errors from Sentry: each node linked to a Sentry project gets its errors and issues over the last 7 days, for the picked environment. Connected on each device, beside this plugin; never through Claude.",
    requires: ['errors'],
    plugsInto: 'errors',
    runs: 'schedule',
    offByDefault: true
  }
]
export const extensionMeta = (id: ExtensionId): ExtensionMeta => EXTENSIONS.find((e) => e.id === id)!

// ---- which are active in a workspace ----
// A workspace keeps two lists: the ones turned off (of those on by default) and the ones turned on (of
// those off by default). Active: required ones always; the rest as those lists say, and only when what
// they build on is active too.
export type ExtensionChoice = { off?: ExtensionId[]; on?: ExtensionId[] }

export function enabledExtensions(off: ExtensionId[] = [], turnedOn: ExtensionId[] = []): Set<ExtensionId> {
  const on = new Set<ExtensionId>()
  for (const e of EXTENSIONS) {
    if (e.planned) continue
    const wanted = e.required || (e.offByDefault ? turnedOn.includes(e.id) : !off.includes(e.id))
    if (wanted && (e.requires ?? []).every((r) => on.has(r))) on.add(e.id)
  }
  return on
}
export const activeIn = (x: ExtensionChoice | undefined): Set<ExtensionId> => enabledExtensions(x?.off, x?.on)

// What builds on an extension, directly or through others.
export function dependentsOf(id: ExtensionId): ExtensionId[] {
  const out: ExtensionId[] = []
  for (const e of EXTENSIONS) if ((e.requires ?? []).some((r) => r === id || out.includes(r))) out.push(e.id)
  return out
}
// What an extension builds on, directly or through others, in dependency order.
export function requirementsOf(id: ExtensionId): ExtensionId[] {
  const out = new Set<ExtensionId>()
  const add = (x: ExtensionId): void => {
    for (const r of extensionMeta(x).requires ?? []) {
      add(r)
      out.add(r)
    }
  }
  add(id)
  return EXTENSIONS.map((e) => e.id).filter((x) => out.has(x))
}

const tidy = (on: ExtensionId[], off: ExtensionId[]): ExtensionChoice => ({ ...(off.length ? { off } : {}), ...(on.length ? { on } : {}) })
function set(x: ExtensionChoice | undefined, id: ExtensionId, active: boolean): ExtensionChoice {
  let on = [...(x?.on ?? [])]
  let off = [...(x?.off ?? [])]
  if (extensionMeta(id).offByDefault) on = active ? [...new Set([...on, id])] : on.filter((y) => y !== id)
  else off = active ? off.filter((y) => y !== id) : [...new Set([...off, id])]
  return tidy(on, off)
}
// Adding one adds what it builds on; removing one removes what builds on it. Required ones stay.
export function activate(x: ExtensionChoice | undefined, id: ExtensionId): ExtensionChoice {
  return [...requirementsOf(id), id].reduce((acc, y) => set(acc, y, true), x ?? {})
}
export function deactivate(x: ExtensionChoice | undefined, id: ExtensionId): ExtensionChoice {
  if (extensionMeta(id).required) return x ?? {}
  return [id, ...dependentsOf(id)].filter((y) => !extensionMeta(y).required).reduce((acc, y) => set(acc, y, false), x ?? {})
}

// Something worth acting on, from any extension: a node without tests now; a cost spike, a slow
// endpoint or a hotspot later. The Gaps page lists them.
export type Severity = 'info' | 'warn' | 'bad'
export interface Finding {
  extension: ExtensionId
  node?: string // the node it's about, if one
  severity: Severity
  text: string
}

// How a node stands in one extension's terms, the same shape for every extension, so the map can show
// any of them the same way (one at a time) and lists can sort by it.
export type Status = 'good' | 'fair' | 'poor' | 'none'

// ---- each extension's data on a node ----

export interface CodeNode {
  sourceFiles: number // source files that are the node's (its folders, or the files that use it)
}

export type TestFramework = Extract<ExtensionId, 'playwright' | 'unit'>

export interface TestingNode {
  counts: Counts // tests by kind
  files: Counts // test files by kind
  specs: Spec[] // its Playwright specs (not unit test files)
  reach?: Reach // test files that use it, for real or mocked
  // Potential coverage: the node's source files, and how many a test reaches (imports or is named after).
  coverage?: { files: number; tested: number; untested?: string[] }
  by?: Partial<Record<TestFramework, Counts>> // the counts, by the framework that found them
}

// Cost: what a node cost over the window, by where the money goes.
export interface CostNode {
  amount: number // USD over the window
  previous: number // USD over the window before it
  lines: { name: string; amount: number }[] // e.g. "Lambda requests", "DynamoDB storage", "Claude API"
  resources: ResourceRef[] // what was billed: the node's own resources
}
export interface CostData {
  window: { from: number; to: number }
  total: number
  previous: number
  unattributed: { name: string; amount: number }[] // billed, but no node's: support, tax, a resource nobody linked
  sample?: boolean
}

// Performance: how fast a node answers, and how busy it is.
export interface PerformanceNode {
  p50: number // ms
  p95: number
  p99: number
  rpm: number // requests (or jobs, queries) a minute
  target: number // the p95 it should stay under, ms
  previousP95: number
  slowest: { name: string; p95: number; rpm: number }[] // its slowest routes, queries or jobs
}
export interface PerformanceData {
  window: { from: number; to: number }
  links: { from: string; to: string; p95: number; rpm: number }[] // calls between nodes
  sample?: boolean
}

// Errors: what fails in a node.
export interface ErrorsNode {
  events: number // over the window
  previous: number
  users: number // people who hit one
  rate?: number // share of requests that fail, 0–1 (needs performance data: not from Sentry's errors alone)
  issues: { title: string; events: number; users: number; firstSeen: number; level: 'error' | 'fatal' | 'warning'; url?: string; id?: string }[]
  source?: string // where it came from: "sentry · acme-api"
}
export interface ErrorsData {
  window: { from: number; to: number }
  events: number
  sample?: boolean
  source?: string // the provider it came from ('sentry'); absent for sample data
  checkedAt?: number
  unlinked?: string[] // nodes that could have errors but aren't linked to any provider's project yet
  setup?: 'add-tracker' | 'connect' // why there's nothing: no error tracker in the workspace, or none connected here
  trackers?: string[] // the trackers added ("Sentry"), for the words
}

export interface NodeExtensions {
  code?: CodeNode
  testing?: TestingNode
  pages?: PagesNode
  screenshots?: ScreenshotsNode
  cost?: CostNode
  performance?: PerformanceNode
  errors?: ErrorsNode
  // What an extension still needs on this node before it can show anything ("Not linked to Sentry", "No
  // address for Production"), shown where its data would be.
  needs?: Partial<Record<ExtensionId, string>>
}

// Pages: a web app's pages and API routes. route is the URL path, with :name for a dynamic part and
// * for a catch-all ("/orders/:id", "/docs/*"); example is a real path for a dynamic one, to open it.
export type PageFramework = 'nextjs' | 'aspnet' | 'sitemap' | 'rules' // rules: Claude's, on the node
export interface Page {
  route: string
  kind: 'page' | 'api'
  file?: string // where it's defined, repo-relative
  by: PageFramework
  how?: string // "app router", "Razor Page", "MVC: OrdersController.Details", "Blazor", "sitemap.xml"
  section?: string // a route group or area: "(marketing)", "Admin"
  methods?: string[] // API routes: GET, POST…
  example?: string // a real path for a dynamic route ("/orders/1001")
  protected?: boolean // behind sign-in (middleware matcher, [Authorize])
  specs?: string[] // the Playwright specs that visit it
}
export interface PagesNode {
  frameworks: PageFramework[]
  pages: Page[]
}

// Screenshots: one per page, per environment, taken when asked. key finds the image on this device
// (it's never in the workspace file).
export interface Shot {
  route: string
  url: string
  key?: string
  at: number
  status?: number // the HTTP status the page answered with
  error?: string // why there's no picture: couldn't reach it, signed out, no example for a dynamic route
}
export interface ScreenshotsNode {
  base: string // the web app's address in that environment
  shots: Shot[]
}

// ---- each extension's data on the whole read ----

export interface PagesData {
  pages: number
  apis: number
}
export interface ScreenshotsData {
  environment: string
  at: number
}

export interface TestingData {
  cases: TestCase[] // every test, by name (the Tests page)
  frameworks: { id: TestFramework; files: number; tests: number }[]
}

export interface SnapshotExtensions {
  ran: ExtensionId[] // the extensions that ran for this read
  testing?: TestingData
  pages?: PagesData
  screenshots?: ScreenshotsData
  cost?: CostData
  performance?: PerformanceData
  errors?: ErrorsData
}

// ---- later: the resources that are a node's, for extensions that read outside services ----

// e.g. { provider: 'aws', kind: 'lambda', id: 'arn:aws:lambda:…' } or { provider: 'sentry', kind: 'project', id: 'orchestrator' }
export interface ResourceRef {
  provider: string
  kind: string
  id: string
  filter?: string // a part of it, when several nodes share one: a Sentry search such as "transaction:/api/orders*"
}

// ---- reading the Testing extension's data off a node (empty when it didn't run, or an older read) ----

type WithExt = { ext?: NodeExtensions }
export const testingOf = (s: WithExt): TestingNode | undefined => s.ext?.testing
export const testsOf = (s: WithExt): Counts => s.ext?.testing?.counts ?? {}
export const testFilesOf = (s: WithExt): Counts => s.ext?.testing?.files ?? {}
export const specsOf = (s: WithExt): Spec[] => s.ext?.testing?.specs ?? []
export const coverageOf = (s: WithExt): TestingNode['coverage'] => s.ext?.testing?.coverage
export const reachOf = (s: WithExt): Reach | undefined => s.ext?.testing?.reach
export type Coverage = NonNullable<TestingNode['coverage']>
// The share of a node's source files a test reaches, as a whole percent; undefined when it has none.
export const coveragePct = (s: WithExt): number | undefined => {
  const c = coverageOf(s)
  return c?.files ? Math.round((c.tested / c.files) * 100) : undefined
}
