import { readdirSync, readFileSync, statSync } from 'fs'
import { dirname, join, relative, sep } from 'path'
import type { Kind, KindRule, LayerId, RepoConfig, SurfaceConfig } from '../shared/types'

// Drafts a repo setup by looking at the repo: workspace folders, API route folders, Lambdas,
// Playwright projects and dependencies. Read only. The person reviews the draft before it's saved.

export const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', 'build', '.next', '.turbo', 'coverage', '.vercel', 'playwright-report', 'test-results'])

const posix = (p: string): string => p.split(sep).join('/')
const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}
const subdirs = (p: string): string[] => {
  try {
    return readdirSync(p, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.'))
      .map((e) => e.name)
  } catch {
    return []
  }
}
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const ACRONYMS = new Set(['api', 'mcp', 'sdk', 'e2e', 'ui', 'ai', 'cms', 'cli'])
const title = (s: string): string =>
  s
    .split(/[-_\s]+/)
    .map((w) => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')

// Folders (to a small depth) matching a test, skipping dependency and build folders.
function findDirs(root: string, match: (name: string, rel: string) => boolean, depth = 3): string[] {
  const out: string[] = []
  const go = (dir: string, d: number): void => {
    for (const name of subdirs(dir)) {
      const full = join(dir, name)
      const rel = posix(relative(root, full))
      if (match(name, rel)) out.push(rel)
      else if (d < depth) go(full, d + 1)
    }
  }
  go(root, 1)
  return out
}

function findFiles(root: string, match: RegExp, depth = 3): string[] {
  const out: string[] = []
  const go = (dir: string, d: number): void => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.isFile() && match.test(e.name)) out.push(join(dir, e.name))
      else if (e.isDirectory() && d < depth && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) go(join(dir, e.name), d + 1)
    }
  }
  go(root, 0)
  return out
}

// ---- dependencies → datastores and outside services ----
// A name ending in '/' matches any package in that scope or prefix.
const SERVICES: { id: string; name: string; layer: LayerId; packages: string[] }[] = [
  { id: 'postgres', name: 'Postgres', layer: 'data', packages: ['@neondatabase/serverless', 'pg', 'postgres', '@vercel/postgres', '@prisma/client', 'drizzle-orm'] },
  { id: 'dynamodb', name: 'DynamoDB', layer: 'data', packages: ['@aws-sdk/client-dynamodb', '@aws-sdk/lib-dynamodb'] },
  { id: 's3', name: 'S3', layer: 'data', packages: ['@aws-sdk/client-s3'] },
  { id: 'redis', name: 'Redis', layer: 'data', packages: ['ioredis', 'redis', '@upstash/redis'] },
  { id: 'clerk', name: 'Clerk', layer: 'outside', packages: ['@clerk/'] },
  { id: 'stripe', name: 'Stripe', layer: 'outside', packages: ['stripe', '@stripe/'] },
  { id: 'ses', name: 'SES email', layer: 'outside', packages: ['@aws-sdk/client-ses', '@aws-sdk/client-sesv2'] },
  { id: 'kms', name: 'KMS', layer: 'outside', packages: ['@aws-sdk/client-kms'] },
  { id: 'ai', name: 'AI models', layer: 'outside', packages: ['@anthropic-ai/sdk', 'openai', 'ai', '@ai-sdk/'] },
  { id: 'contentful', name: 'Contentful', layer: 'outside', packages: ['contentful', 'contentful-management'] },
  { id: 'sanity', name: 'Sanity', layer: 'outside', packages: ['@sanity/client', 'next-sanity', 'sanity'] },
  { id: 'linear', name: 'Linear', layer: 'outside', packages: ['@linear/sdk'] },
  { id: 'resend', name: 'Resend', layer: 'outside', packages: ['resend'] },
  { id: 'sendgrid', name: 'SendGrid', layer: 'outside', packages: ['@sendgrid/'] }
]

function dependencies(repo: string): Set<string> {
  const deps = new Set<string>()
  for (const file of findFiles(repo, /^package\.json$/, 4)) {
    try {
      const pkg = JSON.parse(readFileSync(file, 'utf8'))
      for (const k of ['dependencies', 'devDependencies', 'peerDependencies']) for (const d of Object.keys(pkg[k] ?? {})) deps.add(d)
    } catch {
      /* not JSON: skip */
    }
  }
  return deps
}

// ---- Playwright ----
// Reads project names and testDirs from playwright.config.* with patterns, not by running it.
// Setup, teardown and auth projects are left out; the first project for a folder wins.
export function playwrightRules(repo: string): { rules: KindRule[]; roots: string[] } {
  const rules: KindRule[] = []
  const roots: string[] = []
  for (const file of findFiles(repo, /^playwright\.config\.[cm]?[jt]s$/, 3)) {
    const text = readFileSync(file, 'utf8')
    const base = dirname(file)
    const projectsAt = text.search(/\bprojects\s*:/)
    const head = projectsAt >= 0 ? text.slice(0, projectsAt) : text
    const rootDir = /testDir\s*:\s*['"`]([^'"`]+)['"`]/.exec(head)?.[1] ?? '.'
    roots.push(posix(relative(repo, base)) || '.')
    const body = projectsAt >= 0 ? text.slice(projectsAt) : ''
    const parts = body.split(/\bname\s*:\s*/).slice(1)
    for (const part of parts) {
      const name = /^['"`]([^'"`]+)['"`]/.exec(part)?.[1]
      if (!name) continue
      const testMatch = /testMatch\s*:\s*([^\n,]+)/.exec(part)?.[1] ?? ''
      if (/setup|teardown|auth/i.test(name) || /setup|teardown/i.test(testMatch)) continue
      const dir = /testDir\s*:\s*['"`]([^'"`]+)['"`]/.exec(part)?.[1] ?? rootDir
      const path = posix(relative(repo, join(base, dir)))
      if (!path || path.startsWith('..') || rules.some((r) => r.path === path)) continue
      rules.push({ path, kind: kindForProject(name), source: `Playwright project "${name}"` })
    }
  }
  return { rules, roots }
}

function kindForProject(name: string): Kind {
  if (/regress/i.test(name)) return 'regression'
  if (/e2e|end.?to.?end/i.test(name)) return 'e2e'
  return 'smoke'
}

// ---- the draft ----
export function detectRepo(repo: string): RepoConfig {
  if (!isDir(repo)) throw new Error(`${repo} isn't a folder`)
  const surfaces: SurfaceConfig[] = []
  const used = new Set<string>()
  const add = (s: SurfaceConfig): void => {
    let id = s.id
    for (let i = 2; used.has(id); i++) id = `${s.id}-${i}`
    used.add(id)
    surfaces.push({ ...s, id })
  }

  // Apps: each is a surface. Its API routes, when it has them, are a second one.
  const workspaces = ['apps', 'services'].filter((d) => isDir(join(repo, d)))
  for (const ws of workspaces) {
    for (const name of subdirs(join(repo, ws))) {
      const path = `${ws}/${name}`
      add({ id: slug(name), name: title(name), layer: appLayer(name), paths: [path] })
      for (const api of ['app/api', 'src/app/api', 'pages/api', 'src/pages/api']) {
        if (isDir(join(repo, path, api))) {
          // Route tests usually live elsewhere (tests/, features/) and import the route, so match by
          // import when the app has a path alias for it; otherwise by folder.
          const imp = aliasFor(join(repo, path), api)
          add({ id: `${slug(name)}-api`, name: `${title(name)} API routes`, layer: 'interfaces', ...(imp ? { imports: [imp] } : { paths: [`${path}/${api}`] }) })
          break
        }
      }
    }
  }
  for (const name of subdirs(join(repo, 'packages'))) add({ id: slug(name), name, layer: 'shared', paths: [`packages/${name}`] })

  // Lambdas and other serverless functions.
  for (const path of findDirs(repo, (n) => /^(lambda-functions|lambdas|functions)$/i.test(n), 3)) {
    if (path.startsWith('apps/') || path.startsWith('packages/')) continue
    add({ id: 'lambdas', name: 'Lambdas', layer: 'internal', paths: [path] })
  }

  // Playwright suites: their folders, and kind rules from their projects.
  const pw = playwrightRules(repo)
  for (const root of pw.roots) {
    if (root === '.' || surfaces.some((s) => s.paths?.includes(root))) continue
    add({ id: slug(root) || 'e2e', name: `${title(root.split('/').pop() ?? root)} suite`, layer: 'tooling', paths: [root] })
  }

  // Factory tooling folders at the root.
  for (const name of ['scripts', 'tools', 'infrastructure']) {
    if (isDir(join(repo, name)) && !surfaces.some((s) => s.paths?.includes(name))) add({ id: slug(name), name: title(name), layer: 'tooling', paths: [name] })
  }

  // Datastores and outside services, from dependencies anywhere in the repo.
  const deps = dependencies(repo)
  for (const svc of SERVICES) {
    const found = [...deps].filter((d) => svc.packages.some((p) => (p.endsWith('/') ? d.startsWith(p) : d === p))).sort()
    if (found.length) add({ id: svc.id, name: svc.name, layer: svc.layer, imports: found })
  }

  return { version: 1, surfaces, kindRules: pw.rules, edges: [], detectedAt: Date.now() }
}

// JSON with comments and trailing commas, as tsconfig allows. Comments are only stripped outside
// strings, so "@/*" isn't mistaken for the start of one.
export function parseJsonc(text: string): any {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      out += '\n'
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2)
      if (i < 0) break
      i++
    } else out += c
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'))
}

// The import specifier for a folder inside an app, through its tsconfig path alias:
// "@/*": ["./*"] makes app/api → '@/app/api'. Undefined when no alias covers it.
export function aliasFor(appDir: string, folder: string): string | undefined {
  let paths: Record<string, string[]> | undefined
  try {
    paths = parseJsonc(readFileSync(join(appDir, 'tsconfig.json'), 'utf8'))?.compilerOptions?.paths
  } catch {
    return undefined
  }
  for (const [alias, targets] of Object.entries(paths ?? {})) {
    if (!alias.endsWith('/*')) continue
    for (const t of targets) {
      const base = t.replace(/^\.\//, '').replace(/\*$/, '')
      if (folder.startsWith(base)) return alias.slice(0, -1) + folder.slice(base.length)
    }
  }
  return undefined
}

function appLayer(name: string): LayerId {
  if (/mcp|edge|gateway|api|ingest|worker/i.test(name)) return 'interfaces'
  if (/agent|job|queue|cron|service/i.test(name)) return 'internal'
  return 'public'
}

