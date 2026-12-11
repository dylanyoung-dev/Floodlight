import { useEffect, useState } from 'react'
import type { ProjectConfig, Snapshot, WatchState } from '../../../shared/types'


interface Props {
  title: string
  snapshot: Snapshot | null
  project: ProjectConfig
  watch: WatchState
  onCheck: () => void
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
  const tone = w.state === 'error' ? 'bad' : w.via === 'local' ? 'warn' : busy ? 'busy' : 'ok'
  const text =
    w.state === 'reading'
      ? `Reading new commits on ${w.branch}…`
      : w.state === 'checking'
        ? `Checking ${w.branch ?? 'the branch'}…`
        : w.state === 'error'
          ? w.via === 'folder'
            ? 'Reading the folder, not a branch'
            : 'Couldn’t check the branch'
          : w.via === 'local'
            ? `Following your local ${w.branch}`
            : w.checkedAt
              ? `Up to date · checked ${ago(w.checkedAt)}`
              : 'Watching the branch'
  const detail = [
    w.state === 'error' ? w.error : undefined,
    w.via === 'remote' && remote ? `Following ${w.branch} on ${remote}.` : undefined,
    w.via === 'local' && w.note ? `Following the local ${w.branch} branch: ${w.note}.` : undefined,
    'Floodlight checks for new commits every minute and when you come back to the window, and reads the branch only when it changes.',
    'Click to check now.'
  ]
    .filter(Boolean)
    .join('\n')
  return (
    <button type="button" className={`watch ${tone}`} onClick={onCheck} disabled={busy} title={detail}>
      <span className="watch-dot" aria-hidden="true" />
      {text}
    </button>
  )
}

// https://github.com/org/repo for a GitHub remote (https or ssh form), else undefined.
export function webUrl(remote?: string): string | undefined {
  const m = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(remote ?? '')
  return m ? `https://github.com/${m[1]}/${m[2]}` : undefined
}

export default function TopBar({ title, snapshot, project, watch, onCheck }: Props): JSX.Element {
  const web = webUrl(project.repos[0]?.git.remote)
  return (
    <header className="topbar">
      <div className="topbar-title">
        <h1>{title}</h1>
        {snapshot && (
          <span className="topbar-ref">
            {snapshot.branch}
            {snapshot.commit &&
              (web ? (
                <>
                  {' @ '}
                  <a
                    className="commit"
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
        <span className="pill">Static parse · no tests run</span>
      </div>
      <WatchStatus watch={watch} remote={project.repos[0]?.git.remote} onCheck={onCheck} />
    </header>
  )
}
