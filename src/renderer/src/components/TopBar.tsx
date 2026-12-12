import { useEffect, useState } from 'react'
import type { ProjectConfig, Snapshot, WatchState } from '../../../shared/types'
import { Badge } from '@/components/ui/badge'
import { Moon, Settings, Settings2, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import PageHeader from './PageHeader'


interface Props {
  title: string
  snapshot: Snapshot | null
  project: ProjectConfig
  watch: WatchState
  onCheck: () => void
  onTheme: () => void // dark ↔ light
  onNavigate: (to: 'project' | 'settings') => void
}

const ago = (t: number): string => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  return m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`
}

// What the branch watcher is doing, in place of a refresh button. Clicking it checks now.
function WatchStatus({ watch: w, remote, onCheck }: { watch: WatchState; remote?: string; onCheck: () => void }): JSX.Element {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 15_000)
    return () => clearInterval(t)
  }, [])
  const busy = w.state === 'checking' || w.state === 'reading'
  const tone = w.state === 'error' ? 'bad' : w.via === 'local' || w.via === 'none' ? 'warn' : busy ? 'busy' : 'ok'
  const dot = { ok: 'bg-lime shadow-[0_0_8px_rgba(200,242,80,0.6)]', busy: 'bg-lime animate-pulse', warn: 'bg-warn', bad: 'bg-bad' }[tone]
  const text =
    w.state === 'reading'
      ? `Reading new commits on ${w.branch}…`
      : w.state === 'checking'
        ? `Checking ${w.branch ?? 'the branch'}…`
        : w.state === 'error'
          ? w.via === 'folder'
            ? 'Reading the folder, not a branch'
            : 'Couldn’t check the branch'
          : w.via === 'none'
            ? 'Not cloned on this device · map only'
            : w.via === 'local'
              ? `Following your local ${w.branch}`
              : w.checkedAt
                ? `Up to date · checked ${ago(w.checkedAt)}`
                : 'Watching the branch'
  const detail = [
    w.state === 'error' ? w.error : undefined,
    w.via === 'remote' && remote ? `Following ${w.branch} on ${remote}.` : undefined,
    w.via === 'local' && w.note ? `Following the local ${w.branch} branch: ${w.note}.` : undefined,
    w.via === 'none' ? 'The map comes from the workspace file. Test counts and coverage need the code: set where the repo is cloned in the workspace’s settings.' : w.via !== 'local' && w.note ? `${w.note}.` : undefined,
    'Floodlight checks for new commits every minute and when you come back to the window, and reads the branch only when it changes.',
    'Click to check now.'
  ]
    .filter(Boolean)
    .join('\n')
  return (
    <Button variant="outline" className={cn('h-9 gap-2 rounded-lg bg-muted px-3.5 font-medium text-text-2 hover:text-foreground disabled:opacity-100', tone === 'bad' && 'text-bad')} onClick={onCheck} disabled={busy} title={detail}>
      <span className={cn('fl-status-dot size-2 shrink-0 rounded-full', dot)} aria-hidden="true" />
      {text}
    </Button>
  )
}

// https://github.com/org/repo for a GitHub remote (https or ssh form), else undefined.
export function webUrl(remote?: string): string | undefined {
  const m = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(remote ?? '')
  return m ? `https://github.com/${m[1]}/${m[2]}` : undefined
}

// Beside the status: the theme first, then where to go.
function AppMenu({ onTheme, onNavigate }: Pick<Props, 'onTheme' | 'onNavigate'>): JSX.Element {
  const isLight = document.documentElement.classList.contains('light')
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" className="size-9 rounded-lg bg-muted text-text-2 hover:text-foreground data-[state=open]:text-lime" aria-label="Menu" title="Menu">
          <Settings strokeWidth={1.8} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuItem onSelect={onTheme}>
          {isLight ? <Moon /> : <Sun />}
          {isLight ? 'Switch to dark theme' : 'Switch to light theme'}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onNavigate('project')}>
          <Settings2 />
          Workspace configuration
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onNavigate('settings')}>
          <Settings />
          Settings
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export default function TopBar({ title, snapshot, project, watch, onCheck, onTheme, onNavigate }: Props): JSX.Element {
  const web = webUrl(project.repos[0]?.git.remote)
  return (
    <PageHeader
      title={title}
      actions={
        <div className="flex items-center gap-2">
          <WatchStatus watch={watch} remote={project.repos[0]?.git.remote} onCheck={onCheck} />
          <AppMenu onTheme={onTheme} onNavigate={onNavigate} />
        </div>
      }
    >
      {snapshot && (
        <span className="truncate font-mono text-xs text-muted-foreground">
          {snapshot.branch}
          {snapshot.commit &&
            (web ? (
              <>
                {' @ '}
                <a
                  className="text-inherit no-underline hover:text-lime"
                  href={`${web}/commit/${snapshot.commit}`}
                  onClick={(e) => (e.preventDefault(), window.floodlight.openExternal(`${web}/commit/${snapshot.commit}`))}
                >
                  {snapshot.commit}
                </a>
              </>
            ) : (
              ` @ ${snapshot.commit}`
            ))}
        </span>
      )}
      <Badge variant="outline" className="border-[var(--c-3a3a3a)] px-2.5 py-0.5 text-xs font-normal text-muted-foreground">
        Static parse · no tests run
      </Badge>
    </PageHeader>
  )
}
