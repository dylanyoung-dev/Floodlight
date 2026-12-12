import { useEffect, useState } from 'react'
import { Bug, CircleAlert, ExternalLink, Link2, RefreshCw } from 'lucide-react'
import type { SentryProjectRef, SentryStatus, Surface } from '../../../shared/types'
import type { ErrorsNode, ResourceRef, Status } from '../../../shared/extensions'
import { ListRow, PaneBlock, PaneNote, RowName, Tiles } from '../components/pane'
import { PageBody, Section } from '../components/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Change, STATUS_COLOR, Table, changePart, count } from './kit'
import type { ExtensionView, MapLens, PageProps, PaneProps, Slot } from './types'

// Errors: what fails in each node over the last 7 days, the issues behind it, and who it reaches, from
// the error trackers plugged into it (Sentry now). A node gets its numbers once it's linked to its project
// in one (here in its pane, or by Claude). With none added and connected there are no numbers: each node says what it's waiting for.

const errorsOf = (s: Surface): ErrorsNode | undefined => s.ext?.errors
// None is good; a few with nothing fatal is worth a look; many, or a fatal one, is a problem.
const statusOf = (e: ErrorsNode): Status => (e.events === 0 ? 'good' : e.events < 100 && !e.issues.some((i) => i.level === 'fatal') ? 'fair' : 'poor')
const ago = (t: number): string => {
  const d = Math.round((Date.now() - t) / 86_400_000)
  const m = Math.round(d / 30)
  return d <= 1 ? 'today' : d < 30 ? `${d} days ago` : m === 1 ? 'a month ago' : `${m} months ago`
}
const sentryLink = (s?: { resources?: ResourceRef[] }): ResourceRef | undefined => s?.resources?.find((r) => r.provider === 'sentry' && r.kind === 'project')
// Our own code (apps, APIs, workers) has a Sentry project; datastores and outside services don't.
const runsOwnCode = (s: Surface): boolean => ['public', 'interfaces', 'internal'].includes(s.layer) && !['Test suite', 'Library', 'Lint rules'].includes(s.tech?.type ?? '')

function Mark({ e, size = 30 }: { e: ErrorsNode; size?: number }): JSX.Element {
  return (
    <span className="grid place-items-center" style={{ width: size, height: size }}>
      <Bug style={{ width: size * 0.7, height: size * 0.7, color: STATUS_COLOR[statusOf(e)] }} aria-hidden="true" />
    </span>
  )
}

const lens: MapLens = {
  id: 'errors',
  label: 'Errors',
  card(s) {
    const e = errorsOf(s)
    if (!e) return { status: 'none', dim: true, line: runsOwnCode(s) ? 'not linked to Sentry' : 'not tracked', chipTitle: 'Not tracked' }
    return {
      status: statusOf(e),
      badge: <Mark e={e} />,
      badgeTitle: e.issues[0]?.title ?? 'No errors',
      line: e.events ? `${count(e.events)} errors · ${count(e.users)} users` : 'no errors',
      parts: e.events ? [changePart(e.events, e.previous, 'last week')!] : [{ text: '7 days clean', tone: 'real' }],
      chipTitle: `${count(e.events)} errors in 7 days`
    }
  }
}

function slot(s: Surface): Slot {
  const e = errorsOf(s)
  if (!e) return { label: 'Errors', status: 'none', text: runsOwnCode(s) ? 'not linked' : 'not tracked' }
  return { label: 'Errors', status: statusOf(e), badge: <Mark e={e} size={14} />, text: e.events ? `${count(e.events)} · ${count(e.users)} users` : 'none in 7 days', title: e.issues[0]?.title }
}

function groupSlot(members: Surface[]): Slot {
  const all = members.map(errorsOf).filter((e): e is ErrorsNode => !!e)
  if (!all.length) return { label: 'Errors', status: 'none', text: 'not tracked' }
  const sum: ErrorsNode = { events: all.reduce((a, e) => a + e.events, 0), previous: all.reduce((a, e) => a + e.previous, 0), users: all.reduce((a, e) => a + e.users, 0), issues: all.flatMap((e) => e.issues) }
  return { label: 'Errors', status: statusOf(sum), badge: <Mark e={sum} size={14} />, text: sum.events ? `${count(sum.events)} · ${count(sum.users)} users` : 'none in 7 days', title: `${all.filter((e) => e.events).length} of ${all.length} nodes with errors` }
}

const Level = ({ level }: { level: ErrorsNode['issues'][number]['level'] }): JSX.Element => <Badge variant={level === 'fatal' ? 'destructive' : level === 'warning' ? 'warn' : 'outline'}>{level}</Badge>

// An issue's title, opening it in Sentry when there's a link (the window opens links in the browser).
function IssueTitle({ i }: { i: ErrorsNode['issues'][number] }): JSX.Element {
  if (!i.url) return <span className="font-mono text-xs">{i.title}</span>
  return (
    <a href={i.url} target="_blank" rel="noreferrer" className="font-mono text-xs text-foreground hover:text-lime" onClick={(e) => e.stopPropagation()} title={`${i.id ? `${i.id}: ` : ''}open in Sentry`}>
      {i.title}
    </a>
  )
}

function useSentry(): SentryStatus | null {
  const [status, setStatus] = useState<SentryStatus | null>(null)
  useEffect(() => void window.floodlight.sentryStatus().then(setStatus), [])
  return status
}

// Linking a node to its Sentry project, with a filter when several nodes share one.
function LinkSentry({ current, onResources, others }: { current?: ResourceRef; onResources: (r: ResourceRef[]) => void; others: ResourceRef[] }): JSX.Element {
  const [projects, setProjects] = useState<SentryProjectRef[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pick, setPick] = useState(current?.id ?? '')
  const [filter, setFilter] = useState(current?.filter ?? '')
  useEffect(() => {
    void window.floodlight.sentryProjects().then((r) => ('error' in r ? setError(r.error) : setProjects(r)))
  }, [])
  const save = (): void => onResources([...others, { provider: 'sentry', kind: 'project', id: pick, ...(filter.trim() ? { filter: filter.trim() } : {}) }])
  if (error) return <PaneNote>{error}</PaneNote>
  return (
    <div className="flex flex-col gap-2">
      <NativeSelect value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Sentry project" disabled={!projects}>
        <option value="">{projects ? 'Pick its Sentry project…' : 'Loading projects…'}</option>
        {projects?.map((p) => (
          <option key={p.slug} value={p.slug}>
            {p.name === p.slug ? p.slug : `${p.name} (${p.slug})`}
          </option>
        ))}
      </NativeSelect>
      <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder='Only part of it? A Sentry search, e.g. transaction:/api/orders*' className="font-mono text-xs" />
      <div className="flex justify-end gap-2">
        {current && (
          <Button variant="ghost" size="sm" onClick={() => onResources(others)}>
            Unlink
          </Button>
        )}
        <Button size="sm" disabled={!pick || (pick === current?.id && filter.trim() === (current?.filter ?? ''))} onClick={save}>
          <Link2 />
          {current ? 'Save link' : 'Link'}
        </Button>
      </div>
    </div>
  )
}

// Where to set up what Errors is waiting for, in words.
const setupHint = (need: string): string =>
  need.startsWith('Add')
    ? 'Add an error tracker such as Sentry: workspace configuration → Extensions → Add plugin.'
    : need.startsWith('Connect')
      ? 'Connect it on this device: workspace configuration → Extensions → its Configure.'
      : 'Link it to its project here, or ask Claude to link the nodes.'

function Summary({ surface: s, section, onResources, ran }: PaneProps): JSX.Element | null {
  const e = errorsOf(s)
  const sentry = useSentry()
  const [editing, setEditing] = useState(false)
  useEffect(() => setEditing(false), [s.id])
  const link = sentryLink(section)
  const others = (section?.resources ?? []).filter((r) => r !== link)
  const need = s.ext?.needs?.errors

  // Connected, and this node runs our code but isn't linked yet (or the link is being changed).
  if (sentry?.connected && ran?.includes('sentry') && onResources && (editing || (!link && runsOwnCode(s))))
    return (
      <PaneBlock title="Errors" meta={`Sentry · ${sentry.org}`}>
        {!link && <span className="text-xs text-muted-foreground">Link this node to its Sentry project to see what fails in it.</span>}
        <LinkSentry current={link} others={others} onResources={(r) => (setEditing(false), onResources(r))} />
      </PaneBlock>
    )
  if (need)
    return (
      <PaneBlock title="Errors">
        <span className="flex items-center gap-1.5 text-[13px] font-medium text-warn">
          <CircleAlert className="size-3.5" />
          {need}
        </span>
        <span className="text-xs text-muted-foreground">{setupHint(need)}</span>
      </PaneBlock>
    )
  if (!e) return null
  return (
    <PaneBlock
      title="Errors"
      meta={
        e.source && onResources ? (
          <button type="button" className="cursor-pointer font-mono text-[11px] hover:text-lime" onClick={() => setEditing(true)} title="Change its Sentry link">
            {e.source}
          </button>
        ) : (
          'last 7 days'
        )
      }
    >
      <Tiles
        tiles={[
          { label: 'Errors', value: count(e.events), sub: <Change now={e.events} before={e.previous} since="last week" /> },
          { label: 'Users hit', value: count(e.users), sub: 'saw at least one' },
          e.rate !== undefined
            ? { label: 'Fail rate', value: `${(e.rate * 100).toFixed(e.rate < 0.01 ? 2 : 1)}%`, sub: 'of requests' }
            : { label: 'Issues', value: count(e.issues.length), sub: e.issues.length >= 10 ? 'the 10 most frequent' : 'unresolved' }
        ]}
      />
      {e.issues.length > 0 && (
        <div className="mt-1">
          {e.issues.map((i) => (
            <ListRow key={i.id ?? i.title} title={i.title}>
              <RowName name={<IssueTitle i={i} />} count={`${count(i.events)} · ${count(i.users)} users · first ${ago(i.firstSeen)}`} />
              <Level level={i.level} />
            </ListRow>
          ))}
        </div>
      )}
    </PaneBlock>
  )
}

function ErrorsPage({ snapshot, onPick }: PageProps): JSX.Element {
  const data = snapshot.ext?.errors
  const sentry = useSentry()
  const [busy, setBusy] = useState(false)
  const issues = snapshot.surfaces.flatMap((s) => (errorsOf(s)?.issues ?? []).map((i) => ({ ...i, node: s }))).sort((a, b) => b.events - a.events)
  const unlinked = (data?.unlinked ?? []).map((id) => snapshot.surfaces.find((s) => s.id === id)).filter((s): s is Surface => !!s)
  const refresh = async (): Promise<void> => (setBusy(true), await window.floodlight.refreshServices(), setBusy(false))
  return (
    <PageBody width="wide">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-2xl font-semibold tabular-nums">{count(data?.events ?? 0)}</span>
        <span className="text-[13px] text-muted-foreground">
          errors in {issues.length} issues · last 7 days
          {data?.source?.includes('sentry') && sentry?.connected ? ` · Sentry, ${sentry.org}` : ''}
          {data?.checkedAt ? ` · checked ${ago(data.checkedAt) === 'today' ? new Date(data.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ago(data.checkedAt)}` : ''}
        </span>
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => void refresh()} disabled={busy}>
          <RefreshCw className={busy ? 'animate-spin' : undefined} />
          Refresh
        </Button>
      </div>
      {data?.setup && <PaneNote>{data.setup === 'connect' ? `Nothing read yet: connect ${data.trackers?.join(' or ') ?? 'your error tracker'} on this device (workspace configuration → Extensions → its Configure).` : 'Nothing read yet: add an error tracker such as Sentry (workspace configuration → Extensions → Add plugin).'}</PaneNote>}
      {unlinked.length > 0 && (
        <Section title="Not linked yet" description="Nodes running your code with no project in your error tracker. Pick one, then link it in its pane, or ask Claude to link them.">
          <Table head={[{ label: 'Node', className: 'grow' }, { label: 'Type' }]} onPick={onPick} rows={unlinked.map((s) => ({ id: s.id, node: s.id, cells: [s.name, <span className="text-muted-foreground">{s.tech?.type ?? ''}</span>] }))} />
        </Section>
      )}
      <Section title="Issues" description="Most frequent first. Pick a row to see its node on the map; the title opens it in Sentry.">
        {issues.length ? (
          <Table
            head={[{ label: 'Issue', className: 'grow' }, { label: 'Node' }, { label: 'Level' }, { label: 'Events', className: 'num' }, { label: 'Users', className: 'num' }, { label: 'First seen', className: 'num' }]}
            onPick={onPick}
            rows={issues.map((i) => ({ id: `${i.node.id}:${i.id ?? i.title}`, node: i.node.id, cells: [<IssueTitle i={i} />, i.node.name, <Level level={i.level} />, count(i.events), count(i.users), ago(i.firstSeen)] }))}
          />
        ) : (
          <PaneNote>No unresolved issues in the last 7 days{unlinked.length ? ' in the linked nodes' : ''}.</PaneNote>
        )}
      </Section>
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        <ExternalLink className="size-3" /> Issue titles open in Sentry, in your browser.
      </span>
    </PageBody>
  )
}

export const errorsView: ExtensionView = {
  id: 'errors',
  lens,
  slot,
  groupSlot,
  Summary,
  pages: [{ id: 'errors', title: 'Errors', icon: Bug, Component: ErrorsPage }]
}
