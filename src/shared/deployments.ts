import type { ProjectConfig, SectionConfig } from './types'

// A deployment: one thing that's built and shipped as a unit (a Vercel project, a Lambda stack, a Cloudflare
// Worker). Nodes say which deployments they ship in; a shared package bundled into two apps is in both.
// It's its own thing, not a tag, because it holds data of its own: where it's hosted, and its base address
// in each environment, which the nodes in it build on.
export interface Deployment {
  id: string
  name: string // "AmplifyUP app"
  host?: string // 'Vercel', 'AWS', 'Cloudflare'…
  urls?: Record<string, string> // its base address in each environment (by environment id)
}

// Hosts offered when naming one; any other name is fine too.
export const HOSTS = ['Vercel', 'AWS', 'Cloudflare', 'Netlify', 'Azure', 'Google Cloud', 'Fly.io', 'Render']

export const deploymentsOf = (s: Pick<SectionConfig, 'deployments'> | undefined): string[] => s?.deployments ?? []

const trim = (u: string): string => u.replace(/\/+$/, '')
const joinPath = (base: string, path?: string): string => (path ? `${trim(base)}/${path.replace(/^\/+/, '')}` : trim(base))

// Where a node's address in an environment comes from: its own (it lives somewhere of its own), or its
// deployment's base address plus its path ("/api"), or nowhere yet.
export interface Address {
  url: string
  from: 'node' | 'deployment'
  deployment?: Deployment
}
export function addressOf(p: Pick<ProjectConfig, 'deployments'>, s: Pick<SectionConfig, 'urls' | 'deployments' | 'urlPath'> | undefined, env: string): Address | undefined {
  if (!s) return undefined
  const own = s.urls?.[env]
  if (own) return { url: trim(own), from: 'node' }
  for (const id of deploymentsOf(s)) {
    const d = p.deployments?.find((x) => x.id === id)
    const base = d?.urls?.[env]
    if (d && base) return { url: joinPath(base, s.urlPath), from: 'deployment', deployment: d }
  }
  return undefined
}

// A deployment id from its name: "AmplifyUP app" → "amplifyup-app", unique among the others.
export function deploymentId(name: string, taken: string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'deployment'
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
  return id
}
