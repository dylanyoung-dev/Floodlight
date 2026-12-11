import { posix } from 'path'
import type { SectionConfig, Tech } from '../shared/types'

// What a section is, broad and specific: "Web app" built with "Next.js", a "Database" that is "Neon"
// Postgres. Read from the section's package.json and config files, or for a datastore or outside
// service from the modules it's reached through. A section's "tech" in the project configuration wins.

interface Rule {
  when: (has: (dep: string) => boolean, file: (name: string) => boolean) => boolean
  type?: string
  stack: string[]
}

// Folders: first matching rule for the type; every matching rule adds to the stack.
const APP_RULES: Rule[] = [
  { when: (h) => h('@modelcontextprotocol/sdk'), type: 'MCP server', stack: [] },
  { when: (h, f) => f('wrangler.toml') || f('wrangler.json') || f('wrangler.jsonc') || h('wrangler'), type: 'Worker', stack: ['Cloudflare Workers'] },
  { when: (h) => h('next'), type: 'Web app', stack: ['Next.js'] },
  { when: (h) => h('@remix-run/react') || h('@react-router/dev'), type: 'Web app', stack: ['Remix'] },
  { when: (h) => h('astro'), type: 'Website', stack: ['Astro'] },
  { when: (h) => h('nuxt'), type: 'Web app', stack: ['Nuxt'] },
  { when: (h) => h('@sveltejs/kit'), type: 'Web app', stack: ['SvelteKit'] },
  { when: (h) => h('vite') && h('react'), type: 'Web app', stack: ['React', 'Vite'] },
  { when: (h, f) => h('aws-lambda') || h('@types/aws-lambda') || h('serverless') || f('serverless.yml') || f('template.yaml'), type: 'Functions', stack: ['AWS Lambda'] },
  { when: (h) => h('sst') || h('aws-cdk-lib'), stack: ['AWS'] },
  { when: (h) => h('hono'), type: 'API', stack: ['Hono'] },
  { when: (h) => h('express'), type: 'API', stack: ['Express'] },
  { when: (h) => h('fastify'), type: 'API', stack: ['Fastify'] },
  { when: (h) => h('@playwright/test'), type: 'Test suite', stack: ['Playwright'] },
]

// Modules a datastore or outside service is reached through.
const MODULE_RULES: { match: RegExp; type: string; stack: string[] }[] = [
  { match: /^@neondatabase\//, type: 'Database', stack: ['Postgres', 'Neon'] },
  { match: /^(pg|postgres|@vercel\/postgres|drizzle-orm\/(pg|neon).*)$/, type: 'Database', stack: ['Postgres'] },
  { match: /^@aws-sdk\/(client|lib)-dynamodb$|^dynamoose$|^electrodb$/, type: 'Database', stack: ['DynamoDB', 'AWS'] },
  { match: /^@aws-sdk\/client-s3$|^@aws-sdk\/s3-/, type: 'Big data', stack: ['S3', 'AWS'] },
  { match: /^@aws-sdk\/client-sesv?2?$/, type: 'Email', stack: ['SES', 'AWS'] },
  { match: /^@aws-sdk\/client-kms$/, type: 'Keys', stack: ['KMS', 'AWS'] },
  { match: /^@aws-sdk\/client-(sqs|sns|eventbridge)$/, type: 'Queue', stack: ['AWS'] },
  { match: /^@clerk\//, type: 'Auth', stack: ['Clerk'] },
  { match: /^@anthropic-ai\//, type: 'AI', stack: ['Anthropic'] },
  { match: /^openai$/, type: 'AI', stack: ['OpenAI'] },
  { match: /^@ai-sdk\/|^ai$/, type: 'AI', stack: ['AI SDK'] },
  { match: /^@sanity\/|^next-sanity$|^sanity$/, type: 'CMS', stack: ['Sanity'] },
  { match: /^stripe$|^@stripe\//, type: 'Payments', stack: ['Stripe'] },
  { match: /^@upstash\/redis$|^ioredis$|^redis$/, type: 'Cache', stack: ['Redis'] },
  { match: /^@sentry\//, type: 'Monitoring', stack: ['Sentry'] }
]

const add = (into: string[], more: string[]): void => more.forEach((s) => !into.includes(s) && into.push(s))

// files: every config file the read kept (package.json, wrangler.*, serverless.yml…); read: a file's text.
// A guess, offered in Project configuration; the section's own "tech" is what the map shows.
export function techFor(c: SectionConfig, files: string[], read: (p: string) => string, hints: string[]): Tech | undefined {
  const stack: string[] = []
  let type: string | undefined
  const dirs = (c.paths ?? []).map((p) => p.replace(/\/$/, ''))
  for (const dir of dirs) {
    const deps = new Set<string>()
    let pkg: Record<string, Record<string, string> | undefined> | undefined
    try {
      pkg = JSON.parse(read(posix.join(dir, 'package.json')))
    } catch {
      /* no package.json in that folder */
    }
    // A package built for others to import (peer dependencies, or built with tsup/rollup) is a library:
    // its framework is what it plugs into, not what it is.
    const peers = Object.keys(pkg?.peerDependencies ?? {})
    const dev = Object.keys(pkg?.devDependencies ?? {})
    if (pkg && (peers.length || dev.some((d) => /^(tsup|rollup|unbuild|microbundle)$/.test(d)))) {
      type ??= /eslint-plugin/.test(dir) ? 'Lint rules' : 'Library'
      if (peers.includes('react')) add(stack, ['React'])
      if (peers.includes('next')) add(stack, ['Next.js'])
      continue
    }
    for (const k of ['dependencies', 'devDependencies']) Object.keys(pkg?.[k] ?? {}).forEach((d) => deps.add(d))
    const here = new Set(files.filter((f) => posix.dirname(f) === dir).map((f) => posix.basename(f)))
    for (const r of APP_RULES) {
      if (!r.when((d) => deps.has(d), (n) => here.has(n))) continue
      type ??= r.type
      add(stack, r.stack)
    }
    // A folder of Lambda handlers usually has no package.json of its own.
    if (!type && /(^|\/)(lambdas?|lambda-functions|functions)(\/|$)/.test(dir)) ((type = 'Functions'), add(stack, ['AWS Lambda']))
    if (!type && /eslint-plugin/.test(dir)) type = 'Lint rules'
  }
  for (const m of c.imports ?? []) {
    for (const r of MODULE_RULES) {
      if (!r.match.test(m)) continue
      type ??= r.type
      add(stack, r.stack)
    }
  }
  // Postgres through a plain driver: the host says whose (Neon, Supabase…), from the repo's dependencies
  // or the connection string in .env.example.
  if (stack.includes('Postgres')) for (const h of hints) if (!stack.includes(h)) stack.push(h)
  // An app that talks to Neon, AWS and so on isn't one of them: only datastores and services take a module's stack.
  return type || stack.length ? { ...(type ? { type } : {}), stack } : undefined
}

// Who hosts the repo's Postgres, from any package.json's dependencies and .env.example connection strings.
const HOSTS: [RegExp, string][] = [
  [/@neondatabase\/|\bneon\.tech\b/, 'Neon'],
  [/@supabase\/|\bsupabase\.co\b/, 'Supabase'],
  [/@planetscale\/|\bpsdb\.cloud\b/, 'PlanetScale'],
  [/\brds\.amazonaws\.com\b/, 'RDS']
]
export function postgresHosts(files: string[], read: (p: string) => string): string[] {
  const out = new Set<string>()
  for (const f of files) {
    const base = posix.basename(f)
    if (base !== 'package.json' && !/^\.env\.(example|sample|template)$/.test(base)) continue
    let text = ''
    try {
      text = read(f)
    } catch {
      continue
    }
    if (base === 'package.json') {
      try {
        const pkg = JSON.parse(text)
        text = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).join(' ')
      } catch {
        continue
      }
    }
    for (const [re, name] of HOSTS) if (re.test(text)) out.add(name)
  }
  return [...out]
}


