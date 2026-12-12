import type { ErrorsNode } from '../shared/extensions'

// Sentry's API, read only: the organization's projects, and for one project (or a part of it, by a search
// filter) its errors over a window: how many, how many people, and the issues behind them.
// https://docs.sentry.io/api/

export interface SentryConnection {
  url: string // https://sentry.io, or the region's (https://de.sentry.io)
  org: string // the organization's slug
  token: string // an auth token with org:read, project:read and event:read
}
export interface SentryProject {
  id: string
  slug: string
  name: string
  platform?: string
}

export class SentryError extends Error {}

async function get<T>(c: SentryConnection, path: string, params: [string, string][] = []): Promise<T> {
  const u = new URL(`/api/0/${path}`, c.url.replace(/\/+$/, '') + '/')
  for (const [k, v] of params) u.searchParams.append(k, v)
  let res: Response
  try {
    res = await fetch(u, { headers: { Authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(20_000) })
  } catch (err) {
    throw new SentryError(`couldn't reach ${u.host}: ${(err as Error).message}`)
  }
  if (res.status === 401) throw new SentryError('Sentry turned the token down: check it has org:read, project:read and event:read.')
  if (res.status === 403) throw new SentryError(`the token can't read ${path.split('/').slice(0, 3).join('/')}.`)
  if (res.status === 404) throw new SentryError(`Sentry has no organization "${c.org}" at ${u.host}.`)
  if (!res.ok) throw new SentryError(`Sentry answered ${res.status} for ${path}.`)
  return (await res.json()) as T
}

export async function listProjects(c: SentryConnection): Promise<SentryProject[]> {
  const out = await get<{ id: string; slug: string; name: string; platform?: string | null }[]>(c, `organizations/${encodeURIComponent(c.org)}/projects/`, [['per_page', '100']])
  return out.map((p) => ({ id: String(p.id), slug: p.slug, name: p.name, ...(p.platform ? { platform: p.platform } : {}) })).sort((a, b) => a.slug.localeCompare(b.slug))
}

interface EventsAnswer {
  data: Record<string, number>[]
}
interface IssueAnswer {
  title: string
  count: string
  userCount: number
  firstSeen: string
  level: string
  permalink?: string
  shortId?: string
}

const DAY = 86_400_000
const iso = (t: number): string => new Date(t).toISOString()

// One project's errors over the week before `to`, and the week before that to compare. filter: a Sentry
// search ("transaction:/api/orders*") when several nodes share a project. environment: Sentry's name
// for the one to count ("production"); all of them when absent.
export async function projectErrors(c: SentryConnection, project: SentryProject, to: number, filter = '', environment?: string): Promise<ErrorsNode> {
  const org = encodeURIComponent(c.org)
  const env: [string, string][] = environment ? [['environment', environment]] : []
  const from = to - 7 * DAY
  const totals = (start: number, end: number): Promise<EventsAnswer> =>
    get<EventsAnswer>(c, `organizations/${org}/events/`, [
      ['field', 'count()'],
      ['field', 'count_unique(user)'],
      ['dataset', 'errors'],
      ['project', project.id],
      ['start', iso(start)],
      ['end', iso(end)],
      ['query', filter],
      ...env
    ])
  const [now, before, issues] = await Promise.all([
    totals(from, to),
    totals(from - 7 * DAY, from),
    get<IssueAnswer[]>(c, `organizations/${org}/issues/`, [
      ['project', project.id],
      ['start', iso(from)],
      ['end', iso(to)],
      ['query', `is:unresolved ${filter}`.trim()],
      ['sort', 'freq'],
      ['limit', '10'],
      ...env
    ])
  ])
  const row = now.data[0] ?? {}
  return {
    events: Number(row['count()'] ?? 0),
    previous: Number(before.data[0]?.['count()'] ?? 0),
    users: Number(row['count_unique(user)'] ?? 0),
    issues: issues.map((i) => ({
      title: i.title,
      events: Number(i.count) || 0,
      users: i.userCount ?? 0,
      firstSeen: Date.parse(i.firstSeen) || to,
      level: i.level === 'fatal' ? 'fatal' : i.level === 'warning' ? 'warning' : 'error',
      ...(i.permalink ? { url: i.permalink } : {}),
      ...(i.shortId ? { id: i.shortId } : {})
    }))
  }
}
