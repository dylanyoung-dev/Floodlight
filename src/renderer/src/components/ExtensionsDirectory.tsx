import { useEffect, useMemo, useState } from 'react'
import { AppWindow, Bug, Camera, Code2, DollarSign, FlaskConical, Gauge, Hash, Link2, type LucideIcon, Map as MapIcon, Plus, Search, Settings2, ShieldAlert, TestTube2, Theater, Triangle, X } from 'lucide-react'
import { activate, activeIn, CATEGORIES, deactivate, dependentsOf, EXTENSIONS, extensionMeta, requirementsOf, type ConnectionStatus, type ExtensionCategory, type ExtensionChoice, type ExtensionId, type ExtensionMeta } from '../../../shared/extensions'
import ConnectionForm from './ConnectionForm'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

// A workspace's extensions: the ones active in it, each base with its plugins under it, and a directory
// of every other one to add, searchable and by category. Adding one adds what it builds on; removing one
// removes what builds on it. Changes are saved with the configuration, for everyone on the workspace.

export const ICONS: Record<ExtensionId, LucideIcon> = {
  code: Code2,
  testing: FlaskConical,
  playwright: Theater,
  unit: TestTube2,
  pages: AppWindow,
  nextjs: Triangle,
  aspnet: Hash,
  sitemap: MapIcon,
  screenshots: Camera,
  cost: DollarSign,
  performance: Gauge,
  errors: Bug,
  sentry: ShieldAlert
}
const names = (ids: ExtensionId[]): string => ids.map((x) => extensionMeta(x).name).join(', ')

function Mark({ e, size = 'md' }: { e: ExtensionMeta; size?: 'md' | 'sm' }): JSX.Element {
  const Icon = ICONS[e.id]
  return (
    <span className={cn('grid shrink-0 place-items-center rounded-lg border bg-[var(--c-151515)] text-lime', size === 'md' ? 'size-9' : 'size-7')}>
      <Icon className={size === 'md' ? 'size-[18px]' : 'size-4'} />
    </span>
  )
}

function Badges({ e }: { e: ExtensionMeta }): JSX.Element {
  return (
    <>
      {e.required && <Badge variant="outline">Required</Badge>}
      {e.service && <Badge variant="outline">Reads {e.service}</Badge>}
      {e.runs === 'demand' && <Badge variant="outline">When you ask</Badge>}
    </>
  )
}

interface Props {
  value: ExtensionChoice | undefined
  onChange: (next: ExtensionChoice) => void
  stat?: (id: ExtensionId) => string | undefined // what the last read found ("12 tests in 4 files")
  focus?: { plugin: string; at: number } | null // Claude asked for this plugin's connection
}

// What a plugin still needs before it can run, in a few words; undefined when it's ready.
// (What a plugin needs on a particular node, like a web app's address, shows on that node instead.)
function needs(e: ExtensionMeta, conns: Record<string, ConnectionStatus>): string | undefined {
  if (e.connection) return conns[e.connection.id]?.connected ? undefined : `Not connected to ${e.service} on this device`
  return undefined
}
const configurable = (e: ExtensionMeta): boolean => !!e.connection
// Planned ones (Cost, Performance) have no real source yet: not listed until they do.
const LISTED = EXTENSIONS.filter((e) => !e.planned)

export default function ExtensionsDirectory({ value, onChange, stat, focus }: Props): JSX.Element {
  const active = activeIn(value)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<ExtensionCategory | 'all'>('all')
  const [open, setOpen] = useState(false)
  const [added, setAdded] = useState<ExtensionId[]>([])
  const [conns, setConns] = useState<Record<string, ConnectionStatus>>({})
  const [configuring, setConfiguring] = useState<ExtensionId | null>(null)
  const connIds = EXTENSIONS.filter((e) => active.has(e.id) && e.connection).map((e) => e.connection!.id).join(',')
  useEffect(() => {
    for (const id of connIds.split(',').filter(Boolean)) void window.floodlight.connectionStatus(id).then((st) => setConns((c) => ({ ...c, [id]: st })))
  }, [connIds])
  // Connected on Floodlight's own page (Claude asked): show it here too.
  useEffect(() => window.floodlight.onConnectionsChanged((id) => void window.floodlight.connectionStatus(id).then((st) => setConns((c) => ({ ...c, [id]: st })))), [])
  // Claude asked for a plugin's connection: open its Configure, or find it to add when it isn't in the workspace.
  useEffect(() => {
    const e = focus && EXTENSIONS.find((x) => x.id === focus.plugin)
    if (!e) return
    if (active.has(e.id)) {
      setConfiguring(e.id)
      setTimeout(() => document.getElementById(`ext-${e.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 100)
    } else (setQuery(e.name), setCategory('all'), setOpen(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.at])

  // Active ones as a tree: each base, then the plugins that add to it.
  const roots = LISTED.filter((e) => active.has(e.id) && !(e.plugsInto && active.has(e.plugsInto)))
  const pluginsOf = (id: ExtensionId): ExtensionMeta[] => LISTED.filter((e) => e.plugsInto === id && active.has(e.id))

  const available = useMemo(() => {
    const q = query.trim().toLowerCase()
    return LISTED.filter((e) => !active.has(e.id))
      .filter((e) => category === 'all' || e.category === category)
      .filter((e) => !q || `${e.name} ${e.description} ${e.category} ${e.service ?? ''} ${e.plugsInto ? extensionMeta(e.plugsInto).name : ''}`.toLowerCase().includes(q))
  }, [active, query, category])
  const countIn = (c: ExtensionCategory): number => LISTED.filter((e) => !active.has(e.id) && e.category === c).length

  const remove = (id: ExtensionId): void => onChange(deactivate(value, id))
  const add = (id: ExtensionId): void => onChange(activate(value, id))

  const activeRow = (e: ExtensionMeta, nested?: boolean): JSX.Element => {
    const goesToo = dependentsOf(e.id).filter((x) => active.has(x))
    const found = stat?.(e.id)
    const need = needs(e, conns)
    const open = configuring === e.id
    return (
      <>
      <div id={`ext-${e.id}`} className={cn('flex items-start gap-3 px-4 py-3', nested && 'pl-14', need && 'opacity-90')}>
        <Mark e={e} size={nested ? 'sm' : 'md'} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold text-foreground">{e.name}</span>
            {!nested && <span className="text-[11px] text-muted-foreground">{e.category}</span>}
            {need ? <Badge variant="warn">Disabled · Needs configuration</Badge> : <Badges e={e} />}
          </div>
          <span className="text-xs leading-relaxed text-muted-foreground">{e.description}</span>
          {need ? <span className="text-xs text-warn">{need}. It doesn't run until it's set up.</span> : found && <span className="text-xs text-lime">{found}</span>}
        </div>
        {configurable(e) && (
          <Button
            variant={need ? 'default' : 'ghost'}
            size="sm"
            className={cn('shrink-0', !need && 'text-muted-foreground')}
            aria-expanded={open}
            onClick={() => setConfiguring(open ? null : e.id)}
            title={need ? `Set up ${e.name}` : `${e.name}'s settings`}
          >
            {need ? <Link2 /> : <Settings2 />}
            {need ? 'Configure' : 'Settings'}
          </Button>
        )}
        {!e.required && (
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 text-muted-foreground hover:text-destructive"
            onClick={() => remove(e.id)}
            title={goesToo.length ? `Also removes ${names(goesToo)}, which build${goesToo.length === 1 ? 's' : ''} on it` : `Remove ${e.name} from this workspace`}
          >
            <X />
            Remove
          </Button>
        )}
      </div>
      {open && (
        <div className={cn('border-t border-[var(--c-1c1c1c)] bg-[var(--c-0d0d0d)] px-4 py-4', nested ? 'pl-14' : 'pl-16')}>
          {e.connection && <ConnectionForm spec={e.connection} service={e.service ?? e.name} status={conns[e.connection.id]} onStatus={(st) => setConns((c) => ({ ...c, [e.connection!.id]: st }))} />}
        </div>
      )}
      </>
    )
  }

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <h3 className="text-[15px] font-semibold">Active in this workspace</h3>
          <span className="text-[13px] text-muted-foreground">{active.size}</span>
          <Button size="sm" className="ml-auto" onClick={() => setOpen(true)} disabled={active.size === LISTED.length}>
            <Plus />
            Add plugin
          </Button>
        </div>
        <p className="max-w-3xl text-[13px] text-muted-foreground">Each adds what it knows to the nodes, for everyone on the workspace. Plugins sit under what they add to; required ones are what others build on.</p>
        <div className="overflow-hidden rounded-lg border">
          {roots.map((e) => (
            <div key={e.id} className="border-b last:border-b-0">
              {activeRow(e)}
              {pluginsOf(e.id).map((p) => (
                <div key={p.id} className="border-t border-[var(--c-1c1c1c)]">
                  {activeRow(p, true)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <Dialog open={open} onOpenChange={(v) => (setOpen(v), v || (setQuery(''), setAdded([])))}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Add a plugin</DialogTitle>
            <DialogDescription>Everything Floodlight can add to this workspace, {LISTED.length - active.size} not added yet. Adding a plugin adds what it builds on.</DialogDescription>
          </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-72">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search extensions" className="pl-8" aria-label="Search extensions" />
          </div>
        <div className="flex flex-wrap gap-1.5 sm:ml-auto" role="radiogroup" aria-label="Category">
          {(['all', ...CATEGORIES] as const).map((c) => {
            const n = c === 'all' ? LISTED.length - active.size : countIn(c)
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={category === c}
                onClick={() => setCategory(c)}
                className={cn(
                  'cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors outline-none focus-visible:border-lime',
                  category === c ? 'border-lime bg-lime/10 font-semibold text-lime' : 'text-muted-foreground hover:border-[var(--c-444444)] hover:text-foreground'
                )}
              >
                {c === 'all' ? 'All' : c} <span className="opacity-60">{n}</span>
              </button>
            )
          })}
        </div>
        </div>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        {available.length ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
            {available.map((e) => {
              const brings = requirementsOf(e.id).filter((r) => !active.has(r))
              return (
                <div key={e.id} className="flex flex-col gap-3 rounded-lg border bg-[var(--c-111111)] p-4 transition-colors hover:border-[var(--c-3a3a37)]">
                  <div className="flex items-start gap-3">
                    <Mark e={e} />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[13px] font-semibold text-foreground">{e.name}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {e.category}
                        {e.plugsInto ? ` · plugin for ${extensionMeta(e.plugsInto).name}` : ''}
                      </span>
                    </div>
                  </div>
                  <span className="flex-1 text-xs leading-relaxed text-muted-foreground">{e.description}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badges e={e} />
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" onClick={() => (add(e.id), setAdded((a) => [...a, e.id, ...brings]))}>
                      <Plus />
                      Add
                    </Button>
                    {brings.length > 0 && <span className="text-[11px] text-muted-foreground">adds {names(brings)} too</span>}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed px-4 py-8 text-center text-[13px] text-muted-foreground">
            {query || category !== 'all' ? 'Nothing matches.' : 'Every extension is active in this workspace.'}
          </div>
        )}
        </div>
          <DialogFooter className="items-center sm:justify-between">
            <span className="text-xs text-muted-foreground">{added.length ? `Added ${names(added)}. Save the configuration to keep ${added.length === 1 ? 'it' : 'them'}.` : 'Added ones are kept when you save the configuration.'}</span>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

