import { useCallback, useEffect, useMemo, useState } from 'react'
import { AppWindow, CircleAlert, LayoutGrid, Network, Camera, ExternalLink, ImageOff, KeyRound, Lock, Route, TestTube2, X } from 'lucide-react'
import type { Surface } from '../../../shared/types'
import type { Page, PagesNode, ScreenshotsNode, Shot } from '../../../shared/extensions'
import type { Environment } from '../../../shared/environments'
import { ListRow, Pane, PaneBlock, PaneHead, PaneNote, PaneSub, PaneTitle, Prop, Props as PropList, RowName } from '../components/pane'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { Addressing, ExtensionView, PaneProps } from './types'
import SiteMap from './SiteMap'
import { siteTree, type SiteNode } from './siteTree'

// Pages: a web app's pages and API routes, read from its code (Next.js, ASP.NET Core, a sitemap), and
// with Screenshots on, what each page looks like in the picked environment. The pane says how many and
// where the app lives; its inner view (PagesView) is the pages as cards.

const pagesOf = (s: Surface): PagesNode | undefined => s.ext?.pages
const NAMES: Record<string, string> = { nextjs: 'Next.js', aspnet: 'ASP.NET Core', sitemap: 'sitemap.xml', rules: "Claude's route rules" }
const plural = (n: number, one: string, many = one + 's'): string => `${n} ${n === 1 ? one : many}`


// Taking a web app's screenshots, with progress, from anywhere (the pane or the pages view).
export function useShooting(node: string): { busy: { done: number; of: number } | null; take: () => Promise<string | null> } {
  const [busy, setBusy] = useState<{ done: number; of: number } | null>(null)
  useEffect(() => window.floodlight.onShotsProgress((p) => p.node === node && setBusy(p.of ? p : null)), [node])
  const take = async (): Promise<string | null> => {
    setBusy({ done: 0, of: 1 })
    const r = await window.floodlight.takeScreenshots(node)
    setBusy(null)
    return 'error' in r ? r.error : r.failed.length ? `${r.taken} taken; ${r.failed.length} couldn't be: ${r.failed[0].error}` : null
  }
  return { busy, take }
}

// The app's address in the picked environment, and the buttons that use it. In a deployment, it's the
// deployment's address (set here or in the workspace's Deployments) plus its path; or one of its own.
const URL_OK = /^https?:\/\/[^\s/]+/
// One address or path, saved when it's left or on Enter.
function Field({ value, onSave, placeholder, label, check, mono = true }: { value?: string; onSave?: (v: string | undefined) => void; placeholder: string; label: string; check?: (v: string) => boolean; mono?: boolean }): JSX.Element {
  const [text, setText] = useState(value ?? '')
  useEffect(() => setText(value ?? ''), [value])
  const ok = (): boolean => !text.trim() || !check || check(text.trim())
  const save = (): void => {
    const v = text.trim().replace(/\/+$/, '')
    if (v !== (value ?? '') && ok()) onSave?.(v || undefined)
  }
  return (
    <Input
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && save()}
      placeholder={placeholder}
      className={cn(mono && 'font-mono', 'text-xs', !ok() && 'border-bad')}
      aria-label={label}
      disabled={!onSave}
    />
  )
}

export function AddressRow({ node, addr, environment, shots }: { node: string; addr?: Addressing; environment: Environment; shots: boolean }): JSX.Element {
  const { busy, take } = useShooting(node)
  const [note, setNote] = useState<string | null>(null)
  const [ownOpen, setOwnOpen] = useState(false)
  useEffect(() => setOwnOpen(false), [node])
  const url = addr?.url
  const d = addr?.deployment
  const eg = environment.id === 'dev' ? 'http://localhost:3000' : 'https://app.acme.com'
  const own = (
    <Field value={addr?.own} onSave={addr?.onOwn} check={(v) => URL_OK.test(v)} label={`Its own address in ${environment.name}`} placeholder={d ? `Its own address in ${environment.name}, instead of ${d.name}'s` : `Its address in ${environment.name}, e.g. ${eg}`} />
  )
  return (
    <div className="flex flex-col gap-2">
      {d ? (
        <>
          <div className="grid grid-cols-[1fr_96px] gap-2">
            <Field value={d.urls?.[environment.id]} onSave={addr?.onBase} check={(v) => URL_OK.test(v)} label={`${d.name}'s address in ${environment.name}`} placeholder={`${d.name} in ${environment.name}, e.g. ${eg}`} />
            <Field value={addr?.path} onSave={addr?.onPath && ((v) => addr.onPath!(v ? (v.startsWith('/') ? v : `/${v}`) : undefined))} label="Its path" placeholder="/path" />
          </div>
          <span className="text-[11px] text-muted-foreground">
            {d.name}&apos;s address in {environment.name}, and this node&apos;s path under it, if any.{' '}
            {addr?.own || ownOpen ? null : (
              <button type="button" className="cursor-pointer underline decoration-dotted underline-offset-2 hover:text-foreground" onClick={() => setOwnOpen(true)}>
                Lives somewhere else?
              </button>
            )}
          </span>
          {(addr?.own || ownOpen) && own}
        </>
      ) : (
        own
      )}
      {url && (
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <a href={url} target="_blank" rel="noreferrer" className="truncate font-mono text-foreground hover:text-lime" title="Open it in your browser">
            {url}
          </a>
          <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          {addr?.from === 'deployment' && <span className="shrink-0 text-muted-foreground">from {d?.name}</span>}
        </div>
      )}
      {shots && url && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={!!busy} onClick={() => void take().then(setNote)}>
            <Camera />
            {busy ? `Taking ${busy.done} of ${busy.of}…` : 'Take screenshots'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void window.floodlight.screenshotSignIn(node)} title="Opens the app in a window that shares the screenshots' sign-in: sign in there, close it, then take them again">
            <KeyRound />
            Sign in…
          </Button>
        </div>
      )}
      {shots && !url && (
        <span className="flex items-center gap-1.5 text-xs text-warn">
          <CircleAlert className="size-3.5" />
          No address for {environment.name}: {d ? `give ${d.name} one` : 'give it one, or put it in a deployment that has one'}, to take its screenshots there.
        </span>
      )}
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  )
}

function Summary({ surface: s, environment, addressing, onOpen, ran }: PaneProps): JSX.Element | null {
  const p = pagesOf(s)
  if (!p || !environment) return null
  const pages = p.pages.filter((x) => x.kind === 'page')
  const apis = p.pages.filter((x) => x.kind === 'api')
  const shotsOn = ran?.includes('screenshots') ?? false
  return (
    <PaneBlock title="Pages" meta={p.frameworks.map((f) => NAMES[f]).join(' · ')}>
      <div className="flex items-center gap-3 text-[13px]">
        <span>
          <b className="text-lg font-semibold tabular-nums">{pages.length}</b> <span className="text-muted-foreground">pages</span>
        </span>
        {apis.length > 0 && (
          <span>
            <b className="text-lg font-semibold tabular-nums">{apis.length}</b> <span className="text-muted-foreground">API routes</span>
          </span>
        )}
        {onOpen && (
          <Button variant="outline" size="sm" className="ml-auto" onClick={onOpen}>
            <AppWindow />
            See the pages
          </Button>
        )}
      </div>
      {shotsOn && (
        <AddressRow node={s.id} addr={addressing} environment={environment} shots={shotsOn} />
      )}
    </PaneBlock>
  )
}

// ---- the inner view: the pages as cards ----

function useImage(key?: string): string | null | undefined {
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    setSrc(undefined)
    if (key) void window.floodlight.screenshotImage(key).then((s) => live && setSrc(s))
    else setSrc(null)
    return () => void (live = false)
  }, [key])
  return src
}

// Where a page can be opened: its path (or a real one for a dynamic route) under the app's address.
export const hrefOf = (page: Page, base?: string): string | undefined => {
  const path = /[:*]/.test(page.route) ? page.example : page.route
  return base && path ? base.replace(/\/+$/, '') + path : undefined
}

// A page with no screenshot yet: a drawing of one. A browser bar with its path, and a layout that differs a
// little from page to page (by its route), so a map of them reads as pages, not blanks.
function Wireframe({ page, note }: { page: Page; note?: string }): JSX.Element {
  const h = [...page.route].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
  const cols = 1 + (h % 3)
  const hero = h % 2 === 0
  const dynamic = /[:*]/.test(page.route)
  return (
    <div className="relative flex size-full flex-col bg-[var(--c-0b0b0b)]">
      <div className="flex h-[14%] min-h-3 items-center gap-1 border-b border-[var(--c-1a1a1a)] px-1.5">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-1 rounded-full bg-[var(--c-333333)]" />
        ))}
        <span className="ml-1 min-w-0 flex-1 truncate rounded-sm bg-[var(--c-161616)] px-1 font-mono text-[7px] leading-[10px] text-[var(--c-555555)]">{page.route}</span>
      </div>
      <div className="flex flex-1 flex-col gap-[6%] p-[6%]">
        <div className="flex items-center gap-[4%]">
          <span className="h-1.5 w-[18%] rounded-sm bg-[var(--c-222222)]" />
          <span className="ml-auto h-1 w-[10%] rounded-sm bg-[var(--c-1a1a1a)]" />
          <span className="h-1 w-[10%] rounded-sm bg-[var(--c-1a1a1a)]" />
        </div>
        {hero && <span className="h-[26%] rounded-sm bg-[var(--c-161616)]" />}
        <div className="grid flex-1 gap-[5%]" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {Array.from({ length: cols }, (_, i) => (
            <span key={i} className="flex flex-col gap-1 rounded-sm border border-[var(--c-1a1a1a)] p-[8%]">
              <span className="h-1 w-3/4 rounded-sm bg-[var(--c-222222)]" />
              <span className="h-1 w-1/2 rounded-sm bg-[var(--c-1a1a1a)]" />
            </span>
          ))}
        </div>
      </div>
      <span className="absolute right-1.5 bottom-1.5 flex gap-1">
        {page.protected && (
          <span className="flex items-center gap-0.5 rounded-sm bg-[var(--c-161616)] px-1 py-px text-[9px] text-muted-foreground">
            <Lock className="size-2.5" /> sign-in
          </span>
        )}
        {dynamic && <span className="rounded-sm bg-[var(--c-161616)] px-1 py-px font-mono text-[9px] text-muted-foreground">dynamic</span>}
      </span>
      {note && <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 px-2 text-center text-[10px] text-muted-foreground">{note}</span>}
    </div>
  )
}

// A page's picture: its screenshot, or a drawing of one.
export function PageThumb({ page, shot }: { page: Page; shot?: Shot }): JSX.Element {
  const src = useImage(shot?.key)
  return (
    <div className="relative size-full overflow-hidden">
      {src ? <img src={src} alt={`${page.route} in its browser`} className="size-full object-cover object-top" draggable={false} /> : <Wireframe page={page} note={src === undefined && shot?.key ? 'Loading…' : undefined} />}
      {shot?.error && (
        <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-black/75 px-2 py-1 text-[10px] text-warn">
          <ImageOff className="size-3 shrink-0" />
          <span className="truncate">{shot.error}</span>
        </span>
      )}
    </div>
  )
}

function PageCard({ page, shot, base, picked, onPick }: { page: Page; shot?: Shot; base?: string; picked: boolean; onPick: () => void }): JSX.Element {
  const href = hrefOf(page, base)
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={picked}
      onClick={onPick}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick())}
      className={cn('group flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-[var(--c-111111)] transition-colors hover:border-[var(--c-3a3a37)]', picked && 'border-lime hover:border-lime')}
    >
      <div className="relative aspect-[16/10] overflow-hidden border-b bg-[var(--c-0b0b0b)]">
        <PageThumb page={page} shot={shot} />
      </div>
      <div className="flex flex-col gap-1.5 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-foreground" title={page.route}>
            {page.route}
          </span>
          {href && (
            <a href={href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-lime" title={`Open ${href}`}>
              <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <span title={page.file}>{page.how}</span>
          {page.protected && (
            <span className="inline-flex items-center gap-0.5" title="Behind sign-in">
              <Lock className="size-3" /> sign-in
            </span>
          )}
          {page.example && page.example !== page.route && <span className="font-mono">e.g. {page.example}</span>}
          {(page.specs?.length ?? 0) > 0 && (
            <span className="inline-flex items-center gap-0.5 text-lime" title={page.specs!.join('\n')}>
              <TestTube2 className="size-3" /> {plural(page.specs!.length, 'spec')}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

// A web app's own view: its pages as cards (with screenshots when there are some), by section, then its
// API routes. The bar on top carries the way back, the environment and the switch to its parts.
export function PagesView({ surface, pages, shots, shotsOn, environment, addressing, bar, picked, onPick }: { surface: Surface; pages: PagesNode; shots?: ScreenshotsNode; shotsOn: boolean; environment: Environment; addressing?: Addressing; bar: React.ReactNode; picked?: string | null; onPick: (p: Page | null) => void }): JSX.Element {
  const url = addressing?.url
  const list = pages.pages.filter((p) => p.kind === 'page')
  const apis = pages.pages.filter((p) => p.kind === 'api')
  const bySection = new Map<string, Page[]>()
  for (const p of list) (bySection.get(p.section ?? '') ?? bySection.set(p.section ?? '', []).get(p.section ?? '')!).push(p)
  const shotOf = useCallback((p: Page): Shot | undefined => (shots?.base === url ? shots?.shots.find((x) => x.route === p.route) : undefined), [shots, url])
  // The map first (where things are), the grid to go through every page.
  const [mode, setMode] = useState<'map' | 'grid'>(() => (localStorage.getItem('floodlight.pages.view') === 'grid' ? 'grid' : 'map'))
  const pick = (m: 'map' | 'grid'): void => (setMode(m), localStorage.setItem('floodlight.pages.view', m))
  const head = (
    <div className="flex flex-wrap items-end gap-6">
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{surface.name}</span>
        <span className="text-2xl font-semibold">
          {plural(list.length, 'page')}
          {apis.length > 0 && <span className="text-muted-foreground"> · {plural(apis.length, 'API route')}</span>}
        </span>
        <span className="text-xs text-muted-foreground">
          From {pages.frameworks.map((f) => NAMES[f]).join(', ')}
          {shots ? ` · screenshots from ${new Date(Math.max(...shots.shots.map((x) => x.at))).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} in ${environment.name}` : ''}
        </span>
        <div className="mt-2 flex w-fit rounded-md border p-0.5" role="radiogroup" aria-label="Show the pages as">
          {(['map', 'grid'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => pick(m)}
              className={cn('flex h-6 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-xs', mode === m ? 'bg-accent font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              {m === 'map' ? <Network className="size-3.5" /> : <LayoutGrid className="size-3.5" />}
              {m === 'map' ? 'Map' : 'Grid'}
            </button>
          ))}
        </div>
      </div>
      <div className="ml-auto w-full max-w-md">
        <AddressRow node={surface.id} addr={addressing} environment={environment} shots={shotsOn} />
      </div>
    </div>
  )
  const barRow = <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-2 gap-y-1 border-b bg-background/95 px-6 py-3 text-xs text-muted-foreground backdrop-blur-sm [&_b]:font-bold [&_b]:text-foreground">{bar}</div>
  if (mode === 'map')
    return (
      <div className="flex size-full min-h-0 min-w-0 flex-col bg-background">
        {barRow}
        <div className="border-b px-6 py-4">{head}</div>
        <div className="grid min-h-0 flex-1">
          <SiteMap pages={pages.pages} base={url} shotOf={shotOf} rootName={surface.name} picked={picked ?? null} onPick={onPick} />
        </div>
      </div>
    )
  return (
    <div className="flex min-h-0 min-w-0 flex-col overflow-y-auto bg-background">
      {barRow}
      <div className="flex flex-col gap-8 px-6 py-6">
        {head}
        {!shotsOn && <PaneNote>Turn on Screenshots in the workspace's configuration (Extensions) to see each page as it looks in {environment.name}.</PaneNote>}
        {[...bySection].map(([section, ps]) => (
          <section key={section || '-'} className="flex flex-col gap-3">
            {section && <h3 className="text-[13px] font-semibold text-foreground">{section}</h3>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
              {ps.map((p) => (
                <PageCard key={p.route} page={p} shot={shotOf(p)} base={url} picked={picked === pageKey(p)} onPick={() => onPick(picked === pageKey(p) ? null : p)} />
              ))}
            </div>
          </section>
        ))}
        {apis.length > 0 && (
          <section className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
              <Route className="size-4 text-muted-foreground" /> API routes
            </h3>
            <div className="overflow-hidden rounded-lg border">
              {apis.map((p) => (
                <button
                  type="button"
                  key={`${p.route} ${p.methods?.join()}`}
                  aria-pressed={picked === pageKey(p)}
                  onClick={() => onPick(picked === pageKey(p) ? null : p)}
                  className={cn('flex w-full cursor-pointer items-center gap-3 border-b px-3 py-2 text-left text-[13px] last:border-b-0 hover:bg-accent/40', picked === pageKey(p) && 'bg-accent')}
                >
                  <span className="flex w-28 shrink-0 gap-1">
                    {(p.methods ?? ['ANY']).map((m) => (
                      <Badge key={m} variant="outline" className={cn('font-mono text-[10px]', m === 'GET' ? 'text-lime' : m === 'DELETE' ? 'text-bad' : 'text-foreground')}>
                        {m}
                      </Badge>
                    ))}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono">{p.route}</span>
                  {p.protected && <Lock className="size-3.5 text-muted-foreground" aria-label="Behind sign-in" />}
                  <span className="truncate text-xs text-muted-foreground" title={p.file}>
                    {p.how}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

export const pagesView: ExtensionView = { id: 'pages', Summary }
// Screenshots shows on Pages' cards and in its pane block; it has nothing of its own.
export const screenshotsView: ExtensionView = { id: 'screenshots' }

// ---- a page picked on the site map or in the grid ----

export const pageKey = (p: Page): string => `${p.kind} ${p.route}`

// The pages around a route: the nearest page above it, and what's one level under it on the site map.
function around(pages: Page[], route: string): { parent?: Page; under: SiteNode[]; total: number } {
  const tree = siteTree(pages)
  const find = (n: SiteNode): SiteNode | undefined => (n.path === route ? n : n.children.map(find).find(Boolean))
  const at = route === '/' ? tree : find(tree)
  const segs = route.split('/').filter(Boolean)
  let parent: Page | undefined
  for (let i = segs.length - 1; i >= 0 && !parent; i--) {
    const up = '/' + segs.slice(0, i).join('/')
    parent = pages.find((p) => p.kind === 'page' && p.route === up)
  }
  return { parent, under: at?.children ?? [], total: at?.total ?? 0 }
}

export function PagePanel({ page, app, pages, shot, base, environment, onPick, onClose }: { page: Page; app: string; pages: Page[]; shot?: Shot; base?: string; environment: Environment; onPick: (p: Page) => void; onClose: () => void }): JSX.Element {
  const href = hrefOf(page, base)
  const { parent, under, total } = useMemo(() => around(pages, page.route), [pages, page.route])
  const dynamic = /[:*]/.test(page.route)
  const firstOf = (n: SiteNode): Page | undefined => n.page ?? n.api ?? n.children.map(firstOf).find(Boolean)
  return (
    <Pane>
      <PaneHead
        eyebrow={page.kind === 'api' ? 'API route' : 'Page'}
        action={
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Back to the app">
            <X />
          </Button>
        }
        title={<PaneTitle className="font-mono text-lg break-all">{page.route}</PaneTitle>}
      >
        <PaneSub>
          In {app}
          {page.how ? `, from the ${page.how}` : ''}.
        </PaneSub>
      </PaneHead>

      {page.kind === 'page' && (
        <div className="overflow-hidden rounded-lg border">
          <div className="aspect-[16/10] border-b">
            <PageThumb page={page} shot={shot} />
          </div>
          <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
            {shot?.key ? (
              <span>
                Screenshot from {new Date(shot.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} in {environment.name}
                {shot.status ? ` · HTTP ${shot.status}` : ''}
              </span>
            ) : (
              <span>{shot?.error ?? `No screenshot in ${environment.name} yet`}</span>
            )}
            {href && (
              <a href={href} target="_blank" rel="noreferrer" className="ml-auto inline-flex shrink-0 items-center gap-1 text-foreground hover:text-lime">
                Open <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        </div>
      )}

      <PropList>
        {page.kind === 'api' && (
          <Prop label="Methods">
            <span className="flex flex-wrap gap-1">
              {(page.methods ?? ['ANY']).map((m) => (
                <Badge key={m} variant="outline" className={cn('font-mono text-[10px]', m === 'GET' ? 'text-lime' : m === 'DELETE' ? 'text-bad' : 'text-foreground')}>
                  {m}
                </Badge>
              ))}
            </span>
          </Prop>
        )}
        <Prop label="Address">
          {href ? (
            <a href={href} target="_blank" rel="noreferrer" className="truncate font-mono text-xs hover:text-lime" title={href}>
              {href}
            </a>
          ) : (
            <span className="text-xs text-muted-foreground">{base ? `Dynamic: needs a real path, e.g. from a spec that opens it` : `No address for ${app} in ${environment.name}`}</span>
          )}
        </Prop>
        {dynamic && page.example && (
          <Prop label="Example">
            <span className="font-mono text-xs">{page.example}</span>
          </Prop>
        )}
        <Prop label="Sign-in">
          <span className="inline-flex items-center gap-1 text-xs">
            {page.protected ? (
              <>
                <Lock className="size-3" /> Behind sign-in
              </>
            ) : (
              <span className="text-muted-foreground">Open to anyone</span>
            )}
          </span>
        </Prop>
        {page.section && (
          <Prop label="Section">
            <span className="text-xs">{page.section}</span>
          </Prop>
        )}
        {page.file && (
          <Prop label="Defined in">
            <span className="font-mono text-xs break-all text-muted-foreground">{page.file}</span>
          </Prop>
        )}
      </PropList>

      {page.kind === 'page' && (
        <PaneBlock title="Tests" meta={(page.specs?.length ?? 0) > 0 ? plural(page.specs!.length, 'spec') : undefined}>
          {(page.specs?.length ?? 0) > 0 ? (
            <div className="flex flex-col gap-1">
              {page.specs!.map((s) => (
                <span key={s} className="flex items-center gap-2 font-mono text-xs">
                  <TestTube2 className="size-3.5 shrink-0 text-lime" />
                  <span className="truncate" title={s}>
                    {s}
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <PaneNote>No Playwright spec opens this page.</PaneNote>
          )}
        </PaneBlock>
      )}

      {(parent || under.length > 0) && (
        <PaneBlock title="Around it" meta={total ? plural(total, 'route') + ' below' : undefined}>
          <div className="flex flex-col">
            {parent && (
              <ListRow onClick={() => onPick(parent)} title={`Go to ${parent.route}`}>
                <RowName name={<span className="text-muted-foreground">↑ {parent.route}</span>} mono />
              </ListRow>
            )}
            {under.map((n) => {
              const p = firstOf(n)
              return (
                p && (
                  <ListRow key={n.path} onClick={() => onPick(p)} title={`Go to ${p.route}`}>
                    <RowName name={n.path} count={n.total ? `+${n.total}` : n.api && !n.page ? 'API' : undefined} mono />
                  </ListRow>
                )
              )
            })}
          </div>
        </PaneBlock>
      )}
    </Pane>
  )
}
