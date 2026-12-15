import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Check, Copy, FolderOpen, GitPullRequest, History, Plus, Sparkles, Trash2 } from 'lucide-react'
import type { Handoff, RepoInfoView, WorkspaceInfoView, WorkspaceState } from '../../../shared/types'
import { Note, Section } from './page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'

const when = (t: number): string => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const short = (sha?: string): string => (sha ? sha.slice(0, 7) : '')

// A label above its field.
function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }): JSX.Element {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <Label>{label}</Label>
      {children}
    </div>
  )
}

// How a repo is kept: read only (a snapshot in the workspace) or watched (a file in the repo).
function ModeToggle({ value, onChange }: { value: 'readonly' | 'watched'; onChange: (m: 'readonly' | 'watched') => void }): JSX.Element {
  return (
    <ToggleGroup type="single" value={value} onValueChange={(v) => v && v !== value && onChange(v as 'readonly' | 'watched')}>
      <ToggleGroupItem value="readonly" title="Nothing is written to the repo; the map keeps a snapshot of what Claude read">
        Single Snapshot
      </ToggleGroupItem>
      <ToggleGroupItem value="watched" title="The repo keeps its structure in a file, changed by pull request">
        In Sync
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

// The open workspace: its file and versions, and its repos: how each is kept (read only or watched),
// the branch it follows, where it's cloned on this device, and handing a repo to Claude to map.
// part: the General tab (file and repos) or the Versions tab (the workspace's history).
export default function WorkspacePanel({ part = 'general' }: { part?: 'general' | 'versions' }): JSX.Element {
  const [state, setState] = useState<WorkspaceState | null>(null)
  const [info, setInfo] = useState<WorkspaceInfoView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [handoff, setHandoff] = useState<(Handoff & { title: string; start?: () => Promise<Handoff> }) | null>(null)

  const load = useCallback(async () => {
    const [s, i] = await Promise.all([window.floodlight.getWorkspaceState(), window.floodlight.getWorkspaceInfo()])
    setState(s)
    setInfo(i)
  }, [])
  useEffect(() => {
    void load()
    const off = [window.floodlight.onWorkspace(() => void load()), window.floodlight.onProject(() => void load())]
    return () => off.forEach((f) => f())
  }, [load])

  const run = async <T,>(p: Promise<T | { error: string }>): Promise<T | null> => {
    setError(null)
    const r = await p
    if (r && typeof r === 'object' && 'error' in r) {
      setError((r as { error: string }).error)
      return null
    }
    void load()
    return r as T
  }
  const move = async (): Promise<void> => {
    const f = await window.floodlight.pickWorkspaceFile('save', info?.workspace?.name)
    if (f) await run(window.floodlight.moveWorkspace(f))
  }
  const toClaude = async (title: string, task: 'onboard' | 'add_repository' | 'refresh', repo?: string): Promise<void> => {
    // Shows the prompt first; Claude Code starts only from the note's button.
    const r = await window.floodlight.handoff(task, repo, false)
    setHandoff({ ...r, error: undefined, title, start: () => window.floodlight.handoff(task, repo, true) })
  }

  if (!state || !info) return <div />
  const repos = info.repos
  const unmapped = repos.filter((r) => !r.mapped)
  if (part === 'versions') return <Versions state={state} run={run} error={error} />
  return (
    <>
      <Section title="Workspace file" description="The map: its repos, the lines between them, groups, names and layout. Every device that opens this file shows the same map.">
        <Card className="gap-3 px-4 py-3.5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-mono text-xs break-all text-foreground">{state.file}</span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>
                  Version {state.version} · saved {when(state.savedAt)} on {state.savedBy}
                </span>
                {state.unsaved && <Badge variant="warn">Saving…</Badge>}
              </span>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" size="sm" onClick={() => window.floodlight.openProjectFile()}>
                <FolderOpen />
                Show in folder
              </Button>
              <Button variant="outline" size="sm" onClick={move}>
                Move…
              </Button>
            </div>
          </div>
        </Card>
      </Section>

      <Section
        title="Repositories"
        description="Each repo's structure comes from its code, mapped by Claude. Single Snapshot: nothing is written to the repo; the map keeps a snapshot. In Sync: the repo keeps its structure in a file, changed by pull request."
        action={
          <>
            {repos.length > 1 && unmapped.length > 0 && (
              <Button variant="outline" size="sm" onClick={() => toClaude('Map every repository', 'onboard')}>
                <Sparkles />
                Map every repository
              </Button>
            )}
            <Button size="sm" onClick={() => setConnecting(true)}>
              <Plus />
              Connect a repository
            </Button>
          </>
        }
      >
        {repos.map((r) => (
          <RepoCard key={r.id} repo={r} onChanged={load} onError={setError} onRefresh={() => toClaude(`Refresh ${r.name}`, 'refresh', r.id)} />
        ))}
        {!repos.length && (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-10 text-center">
            <p className="text-[13px] text-muted-foreground">No repositories yet. Connect one and Claude maps it.</p>
            <Button size="sm" onClick={() => setConnecting(true)}>
              <Plus />
              Connect a repository
            </Button>
          </div>
        )}
        {handoff && <HandoffNote handoff={handoff} onClose={() => setHandoff(null)} />}
      </Section>

      <ConnectRepo
        open={connecting}
        onDone={(r) => {
          setConnecting(false)
          if (r) setHandoff({ ...r, title: `Map ${r.repo.name}` })
          void load()
        }}
      />

      {error && <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>}
    </>
  )
}

// Each save of the workspace file, newest first, to put an older one back.
function Versions({ state, run, error }: { state: WorkspaceState; run: <T>(p: Promise<T>) => Promise<T | null>; error: string | null }): JSX.Element {
  return (
    <>
      {error && <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>}
      <Section title="Versions" description="Each save of the workspace file. Claude's changes save as one version per piece of work. Putting an older one back saves it as a new version; read only snapshots stay as they are.">
        <ol className="divide-y overflow-hidden rounded-lg border bg-card">
          {state.history.map((h) => (
            <li key={h.version} className="group flex items-center gap-3 px-4 py-2.5">
              <span className={cn('w-9 shrink-0 font-mono text-xs text-muted-foreground', h.version === state.version && 'text-lime')}>v{h.version}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[13px]">{h.note || (h.changed.length ? `Changed ${h.changed.join(', ')}` : 'Saved')}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {when(h.savedAt)} on {h.savedBy}
                  {h.note && h.changed.length ? ` · ${h.changed.join(', ')}` : ''}
                </span>
              </div>
              {h.version === state.version ? (
                <Badge variant="outline">Current</Badge>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  className="opacity-60 group-hover:opacity-100"
                  onClick={() => window.confirm(`Put version ${h.version} back? It's saved as a new version.`) && void run(window.floodlight.restoreVersion(h.version))}
                >
                  Put back
                </Button>
              )}
            </li>
          ))}
        </ol>
      </Section>
    </>
  )
}

function RepoCard({ repo: r, onChanged, onError, onRefresh }: { repo: RepoInfoView; onChanged: () => void; onError: (e: string) => void; onRefresh: () => void }): JSX.Element {
  const [branch, setBranch] = useState(r.branch ?? '')
  const [history, setHistory] = useState<{ sha: string; at: number; author: string; subject: string }[] | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  useEffect(() => setBranch(r.branch ?? ''), [r.branch])
  const update = async (patch: Parameters<typeof window.floodlight.updateRepo>[1]): Promise<void> => {
    const res = await window.floodlight.updateRepo(r.id, patch)
    if ('error' in res) onError(res.error)
    onChanged()
  }
  const pick = async (): Promise<void> => {
    const f = await window.floodlight.pickFolder()
    if (f) await update({ clonePath: f.path })
  }
  // Read from its URL alone: Floodlight fetches the branch's latest commit and reads the repo at it.
  const [fetching, setFetching] = useState(false)
  const pinLatest = async (): Promise<void> => {
    setFetching(true)
    const res = await window.floodlight.pinLatest(r.id)
    setFetching(false)
    if ('error' in res) onError(res.error)
    onChanged()
  }
  const showHistory = async (): Promise<void> => {
    if (history) return setHistory(null)
    const h = await window.floodlight.structureHistory(r.id)
    if ('error' in h) onError(h.error)
    else setHistory(h)
  }
  const view = async (sha: string | null): Promise<void> => {
    const res = await window.floodlight.viewStructure(r.id, sha)
    if ('error' in res) onError(res.error)
    else setViewing(sha)
  }
  const pr = async (): Promise<void> => {
    const res = await window.floodlight.openStructurePr(r.id)
    if ('error' in res) onError(res.error)
    else void window.floodlight.openExternal(res.url)
    onChanged()
  }
  const status = r.mapped ? `${r.nodes} nodes${r.mappedFrom ? ` · mapped from ${short(r.mappedFrom)}` : ''}` : r.mode === 'watched' ? `No ${r.file ?? 'structure file'} in the repo yet` : 'Not mapped yet'
  return (
    <Card className="gap-0 py-0">
      <div className="flex items-start justify-between gap-4 px-4 pt-3.5 pb-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold">{r.name}</span>
            <Badge variant={r.mapped ? 'default' : 'outline'}>{status}</Badge>
            {r.pendingChange && <Badge variant="warn">Changes not in the repo yet</Badge>}
            {viewing && <Badge variant="mocked">Viewing {short(viewing)}</Badge>}
          </div>
          <span className="truncate font-mono text-[11.5px] text-muted-foreground" title={r.url}>
            {r.url}
          </span>
        </div>
        <ModeToggle value={r.mode} onChange={(mode) => void update({ mode })} />
      </div>

      <div className="grid grid-cols-[180px_1fr] gap-3 border-t px-4 py-3">
        <Field label="Branch">
          <Input className="font-mono text-xs" value={branch} placeholder="default branch" onChange={(e) => setBranch(e.target.value)} onBlur={() => branch !== (r.branch ?? '') && void update({ branch: branch.trim() || null })} />
        </Field>
        {r.pin ? (
          <Field label="Read from its URL">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={r.clonedHere ?? undefined}>
                at {short(r.pin)} · {r.copy ? "Floodlight's copy is on this device" : "fetched when this device's git can reach it"}
              </span>
              <Button variant="outline" onClick={() => void pinLatest()} disabled={fetching} title="Fetch the branch's latest commit and read the repo at it">
                {fetching ? 'Fetching…' : 'Read the latest'}
              </Button>
              <Button variant="ghost" onClick={() => update({ pin: null })} title="Stop reading it from its URL, and delete Floodlight's copy. The map stays, without what needs the code (test counts, pages).">
                Unpin
              </Button>
            </div>
          </Field>
        ) : (
          <Field label="Cloned on this device">
            <div className="flex gap-2">
              <Input className="font-mono text-xs" value={r.clonedHere ?? ''} readOnly placeholder="Not cloned here: the map shows it, without test counts" />
              {!r.clonedHere && r.url && r.mode === 'readonly' && (
                <Button variant="outline" onClick={() => void pinLatest()} disabled={fetching} title="Floodlight fetches the branch's latest commit into its own folder and reads it there: no clone needed">
                  {fetching ? 'Fetching…' : 'Read from its URL'}
                </Button>
              )}
              <Button variant="outline" onClick={pick} disabled={fetching}>
                Browse…
              </Button>
              {r.clonedHere && (
                <Button variant="ghost" onClick={() => update({ clonePath: null })} title="Forgets where it is; the folder stays">
                  Clear
                </Button>
              )}
            </div>
          </Field>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-[var(--c-0f0f0f)] px-4 py-2.5">
        <Button
          variant="ghost"
          size="sm"
          className="mr-auto text-muted-foreground hover:text-destructive"
          onClick={() => window.confirm(`Take ${r.name} out of the workspace? Its nodes go from the map; the repo isn't touched.`) && void window.floodlight.removeRepo(r.id).then(onChanged)}
        >
          <Trash2 />
          Remove
        </Button>
        {r.mode === 'watched' && (
          <Button variant="ghost" size="sm" onClick={showHistory}>
            <History />
            {history ? 'Hide history' : 'History'}
          </Button>
        )}
        {r.mode === 'watched' && r.pendingChange && (
          <>
            <Button variant="outline" size="sm" onClick={() => window.confirm(`Drop this device's changes to ${r.name}'s structure?`) && void window.floodlight.dropPending(r.id).then(onChanged)}>
              Drop changes
            </Button>
            <Button size="sm" onClick={pr}>
              <GitPullRequest />
              Open pull request
            </Button>
          </>
        )}
        {r.mode === 'readonly' && (
          <Button variant="outline" size="sm" onClick={onRefresh} title="Claude maps it again from its branch's latest code">
            <Sparkles />
            {r.mapped ? 'Refresh with Claude Code' : 'Map with Claude Code'}
          </Button>
        )}
      </div>

      {history && (
        <ol className="divide-y border-t">
          {viewing && (
            <li className="px-4 py-2">
              <Button variant="outline" size="sm" onClick={() => view(null)}>
                Back to the latest
              </Button>
            </li>
          )}
          {history.map((h) => (
            <li key={h.sha} className="flex items-center gap-3 px-4 py-2">
              <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{short(h.sha)}</span>
              <span className="min-w-0 flex-1 truncate text-[13px]">
                {h.subject}{' '}
                <span className="text-xs text-muted-foreground">
                  · {when(h.at)} · {h.author}
                </span>
              </span>
              <Button variant="ghost" size="sm" disabled={viewing === h.sha} onClick={() => view(h.sha)}>
                {viewing === h.sha ? 'On the map' : 'View'}
              </Button>
            </li>
          ))}
          {!history.length && <li className="px-4 py-3 text-xs text-muted-foreground">The structure file isn't in the repo's history yet.</li>}
        </ol>
      )}
    </Card>
  )
}

// A repo's name from its URL: the last part, words in proper case, no hyphens ("billing-service.git" → "Billing Service").
export function nameFromUrl(url: string): string {
  const last = url.trim().replace(/[/\\]+$/, '').split(/[/\\:]/).pop() ?? ''
  return last
    .replace(/\.git$/i, '')
    .split(/[-_.\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ')
}

function ConnectRepo({ open, onDone }: { open: boolean; onDone: (r: (Handoff & { repo: RepoInfoView }) | null) => void }): JSX.Element {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [branch, setBranch] = useState('')
  const [mode, setMode] = useState<'readonly' | 'watched'>('readonly')
  const [clone, setClone] = useState('') // a clone they already have
  const [where, setWhere] = useState<'clone' | 'have' | 'none'>('clone')
  const [launch, setLaunch] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [named, setNamed] = useState(false) // the name was typed, so the URL no longer fills it
  useEffect(() => {
    if (!open) return
    setUrl('')
    setName('')
    setNamed(false)
    setBranch('main')
    setMode('readonly')
    setClone('')
    setWhere('clone')
    setError(null)
  }, [open])
  const pick = async (): Promise<void> => {
    const f = await window.floodlight.pickFolder()
    if (!f) return
    setClone(f.path)
    setWhere('have')
    const u = url || f.git.remote || ''
    if (!url && u) setUrl(u)
    if (f.git.branch && (!branch || branch === 'main')) setBranch(f.git.branch)
    if (!named) setName(u ? nameFromUrl(u) : f.name)
  }
  const connect = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const clonePath = where === 'have' ? clone || undefined : undefined
    const r = await window.floodlight.connectRepo({ url: url.trim(), name: name.trim() || undefined, branch: branch.trim() || undefined, mode, clonePath, fromUrl: where === 'clone' }, launch)
    setBusy(false)
    if ('repo' in r) onDone(r)
    else setError(r.error ?? 'Not connected.')
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onDone(null)}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Connect a repository</DialogTitle>
          <DialogDescription>Floodlight adds it to the workspace, then hands it to Claude to map. The map fills in as Claude works.</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (url.trim() && !busy) void connect()
          }}
        >
          <Field label="Repository URL">
            <Input
              className="font-mono text-xs"
              value={url}
              onChange={(e) => (setUrl(e.target.value), !named && setName(nameFromUrl(e.target.value)))}
              placeholder="https://github.com/org/repo"
              autoFocus
            />
          </Field>
          <div className="grid grid-cols-[1fr_180px] gap-3">
            <Field label="Name">
              <Input value={name} onChange={(e) => (setName(e.target.value), setNamed(e.target.value.trim() !== ''))} placeholder="from the URL" />
            </Field>
            <Field label="Branch">
              <Input className="font-mono text-xs" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="default branch" />
            </Field>
          </div>
          <Field label="On this device">
            <div className="flex flex-col gap-2">
              <div className="flex w-fit rounded-md border p-0.5" role="radiogroup" aria-label="On this device">
                {(
                  [
                    ['clone', 'Read from its URL'],
                    ['have', 'My clone'],
                    ['none', 'No code']
                  ] as const
                ).map(([v, l]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={where === v}
                    onClick={() => (setWhere(v), v === 'clone' && setMode('readonly'))}
                    className={cn('h-6 cursor-pointer rounded-[5px] px-2.5 text-xs', where === v ? 'bg-accent font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}
                  >
                    {l}
                  </button>
                ))}
              </div>
              {where === 'have' && (
                <div className="flex gap-2">
                  <Input className="font-mono text-xs" value={clone} readOnly placeholder="Where it's cloned" aria-label="Your clone" />
                  <Button variant="outline" onClick={pick}>
                    Browse…
                  </Button>
                </div>
              )}
              <span className="text-xs text-muted-foreground">
                {where === 'clone'
                  ? "Floodlight fetches the branch's latest commit into its own folder (that commit only, no history) and reads the repo at it, read only. Uses the access git already has on this machine, so a private repo works when git here can reach it; it never asks for credentials. Other devices fetch the same commit when their git can reach it. Read the latest whenever you want newer code."
                  : where === 'have'
                    ? 'Floodlight reads it from there and follows the branch as it changes; it never changes your checkout.'
                    : "Claude can still map it, but Floodlight can't read its code: no test counts, pages or CI/CD until it's cloned."}
              </span>
            </div>
          </Field>
          <div className="flex items-center justify-between gap-4 rounded-lg border bg-card px-3 py-2.5">
            <div className="flex flex-col gap-0.5">
              <span className="text-[13px]">Kept</span>
              <span className="text-xs text-muted-foreground">{mode === 'readonly' ? 'A snapshot in the workspace; nothing written to the repo.' : 'A structure file in the repo, changed by pull request.'}</span>
            </div>
            <ModeToggle value={mode} onChange={setMode} />
          </div>
          <Label className="cursor-pointer text-[13px] font-normal text-foreground">
            <Checkbox checked={launch} onCheckedChange={(c) => setLaunch(c === true)} />
            Start Claude Code to map it
          </Label>
          {error && <div className="max-h-40 overflow-y-auto rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive [overflow-wrap:anywhere]">{error}</div>}
          <DialogFooter>
            <Button variant="ghost" onClick={() => onDone(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!url.trim() || busy || (where === 'have' && !clone)}>
              {busy ? (where === 'clone' ? 'Fetching…' : 'Connecting…') : where === 'clone' ? 'Fetch and connect' : 'Connect'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function HandoffNote({ handoff: given, onClose }: { handoff: Handoff & { title: string; start?: () => Promise<Handoff> }; onClose: () => void }): JSX.Element {
  const [copied, setCopied] = useState(false)
  const [started, setStarted] = useState<Handoff | null>(null)
  const [starting, setStarting] = useState(false)
  useEffect(() => setStarted(null), [given])
  const handoff = { ...given, ...(started ? { launched: started.launched, error: started.error } : {}) }
  const start = async (): Promise<void> => {
    if (!given.start) return
    setStarting(true)
    setStarted(await given.start())
    setStarting(false)
  }
  return (
    <Card className="gap-3 border-lime-dim/50 bg-lime-bg/40 px-4 py-3.5">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-lime" />
        <span className="text-[13px] font-semibold">{handoff.title}</span>
      </div>
      <Note>
        {handoff.launched
          ? 'Claude Code started in a new terminal with this prompt. The map updates as it works.'
          : `${handoff.error ? `${handoff.error} ` : ''}Paste this into Claude (Claude Code or Claude Desktop, with Floodlight added)${given.start ? ', or start Claude Code with it' : ''}: the map updates as it works.`}
      </Note>
      <pre className="overflow-x-auto rounded-md border bg-[var(--c-0c0c0c)] p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-text-2">{handoff.prompt}</pre>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(handoff.prompt).then(() => setCopied(true))}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy prompt'}
        </Button>
        {given.start && !handoff.launched && (
          <Button size="sm" onClick={() => void start()} disabled={starting}>
            <Sparkles />
            {starting ? 'Starting…' : 'Open in Claude Code'}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </Card>
  )
}
