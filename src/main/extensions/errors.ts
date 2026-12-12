import { extensionMeta, type ErrorsData, type ErrorsNode, type ExtensionMeta, type Finding } from '../../shared/extensions'
import { listProjects, projectErrors, type SentryConnection, type SentryProject } from '../sentry'
import type { ServiceContext, ServiceExtension } from './types'

// Errors: what fails in each node, from whichever error trackers plug into it. Each provider (Sentry now;
// CloudWatch, Datadog later) reads the nodes linked to its own resources and gives the same ErrorsNode.
// With no provider active and connected on this device there are no numbers: each node says what it's waiting for.

export interface ErrorsProvider {
  meta: ExtensionMeta
  connected(ctx: ServiceContext): Promise<boolean> // set up on this device
  run(ctx: ServiceContext): Promise<{ nodes: Record<string, ErrorsNode>; findings: Finding[]; linked: Set<string> }>
}

const DAY = 86_400_000
// Our own code runs where Sentry can see it: apps, APIs and workers. Datastores and outside services
// don't have a Sentry project; their failures show in the project of the code that calls them.
const OWN_CODE = new Set(['public', 'interfaces', 'internal'])
const NOT_RUNNING = new Set(['Test suite', 'Library', 'Lint rules'])
const couldHaveErrors = (n: ServiceContext['nodes'][number]): boolean => OWN_CODE.has(n.layer) && !NOT_RUNNING.has(n.tech?.type ?? '')

export async function readConnection(ctx: Pick<ServiceContext, 'credential'>): Promise<SentryConnection | null> {
  const raw = await ctx.credential('sentry')
  if (!raw) return null
  try {
    const c = JSON.parse(raw) as SentryConnection
    return c.token && c.org ? { url: c.url || 'https://sentry.io', org: c.org, token: c.token } : null
  } catch {
    return null
  }
}

// A few at a time, so a big map doesn't fire a hundred requests at once.
async function inTurns<T>(jobs: (() => Promise<T>)[], at = 4): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < jobs.length; i += at) out.push(...(await Promise.all(jobs.slice(i, i + at).map((j) => j()))))
  return out
}

// Sentry: each node linked to a Sentry project (its resources, set in its pane or by Claude) gets that
// project's errors over the last 7 days, or the part of them its filter picks.
export const sentryProvider: ErrorsProvider = {
  meta: extensionMeta('sentry'),
  connected: async (ctx) => !!(await readConnection(ctx)),
  async run(ctx) {
    const conn = (await readConnection(ctx))!

    const to = Math.floor(Date.now() / (60 * 60 * 1000)) * 60 * 60 * 1000 // to the hour, so numbers hold still between refreshes
    const projects = await listProjects(conn)
    const bySlug = new Map(projects.map((p) => [p.slug, p]))
    const nodes: Record<string, ErrorsNode> = {}
    const findings: Finding[] = []
    const linked = new Set<string>()

    const jobs = ctx.nodes.flatMap((n) => {
      const link = ctx.resourcesOf(n.id).find((r) => r.provider === 'sentry' && r.kind === 'project')
      if (!link) return []
      linked.add(n.id)
      const project: SentryProject | undefined = bySlug.get(link.id)
      if (!project) {
        findings.push({ extension: 'errors', node: n.id, severity: 'warn', text: `${n.name} is linked to the Sentry project "${link.id}", which ${conn.org} doesn't have` })
        return []
      }
      return [
        async () => {
          try {
            const e = await projectErrors(conn, project, to, link.filter, ctx.environment.sentry)
            nodes[n.id] = { ...e, source: `sentry · ${project.slug}${ctx.environment.sentry ? ` · ${ctx.environment.sentry}` : ''}${link.filter ? ` · ${link.filter}` : ''}` }
            const up = e.previous ? Math.round(((e.events - e.previous) / e.previous) * 100) : 0
            if (e.events >= 50 && up >= 50) findings.push({ extension: 'errors', node: n.id, severity: 'bad', text: `${n.name} has ${up}% more errors than the week before (${e.previous.toLocaleString('en-US')} → ${e.events.toLocaleString('en-US')})` })
            const fatal = e.issues.find((i) => i.level === 'fatal')
            if (fatal) findings.push({ extension: 'errors', node: n.id, severity: 'warn', text: `${n.name} has a fatal error: ${fatal.title}` })
          } catch (err) {
            findings.push({ extension: 'errors', node: n.id, severity: 'warn', text: `${n.name}: ${(err as Error).message}` })
          }
        }
      ]
    })
    await inTurns(jobs)
    return { nodes, findings, linked }
  }
}

export const ERRORS_PROVIDERS: ErrorsProvider[] = [sentryProvider]

// The base: runs the providers that are active (on in the workspace) and connected (on this device).
export function errorsWith(active: ErrorsProvider[]): ServiceExtension<ErrorsNode, ErrorsData> {
  return {
    meta: extensionMeta('errors'),
    async run(ctx) {
      const ready = (await Promise.all(active.map(async (p) => ((await p.connected(ctx)) ? p : null)))).filter((p): p is ErrorsProvider => !!p)
      const to = Math.floor(Date.now() / (60 * 60 * 1000)) * 60 * 60 * 1000
      const window = { from: to - 7 * DAY, to }
      const own = ctx.nodes.filter(couldHaveErrors)
      // Nothing to read yet: no made-up numbers, but each node running code says what it's waiting for.
      if (!ready.length) {
        const trackers = active.map((p) => p.meta.name)
        const text = trackers.length ? `Connect ${trackers.join(' or ')}` : 'Add an error tracker'
        return { nodes: {}, data: { window, events: 0, setup: trackers.length ? 'connect' : 'add-tracker', ...(trackers.length ? { trackers } : {}) }, needs: Object.fromEntries(own.map((n) => [n.id, text])), findings: [] }
      }
      const nodes: Record<string, ErrorsNode> = {}
      const findings: Finding[] = []
      const linked = new Set<string>()
      for (const p of ready) {
        const r = await p.run(ctx)
        for (const [id, e] of Object.entries(r.nodes)) nodes[id] ??= e // a node linked in two trackers: the first one's
        findings.push(...r.findings)
        r.linked.forEach((id) => linked.add(id))
      }
      const unlinked = own.filter((n) => !linked.has(n.id)).map((n) => n.id)
      const names = ready.map((p) => p.meta.name).join(' or ')
      if (unlinked.length) findings.push({ extension: 'errors', severity: 'info', text: `${unlinked.length} of the nodes running code aren't linked to ${names} yet` })
      return {
        nodes,
        data: { window, events: Object.values(nodes).reduce((a, e) => a + e.events, 0), source: ready.map((p) => p.meta.id).join(','), checkedAt: Date.now(), unlinked },
        needs: Object.fromEntries(unlinked.map((id) => [id, `Not linked to ${names}`])),
        findings
      }
    }
  }
}
