import type { Pipeline, RepoRef } from '../../../shared/types'
import { PIPELINE_KINDS } from '../flow/ArchView'
import { PipelineIcon } from '../flow/archNodes'
import { webUrl } from './TopBar'
import { ExternalLink } from 'lucide-react'
import { Chip, Pane, PaneBlock, PaneHead, PaneSub, PaneTitle } from './pane'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface Props {
  pipeline: Pipeline
  repo?: RepoRef
  names: Map<string, string> // node id → name
  deployments: Map<string, string> // deployment id → name
  environments: Map<string, string> // environment id → name
  onPick: (id: string) => void // select a node it touches
}

// A CI/CD workflow, selected in the CI/CD view: when it runs, its jobs in order, what it ships, what it touches.
export default function PipelinePanel({ pipeline: p, repo, names, deployments, environments, onPick }: Props): JSX.Element {
  const web = webUrl(repo?.git.remote)
  const branch = repo?.git.branch
  const open = (url: string): void => void window.floodlight.openExternal(url)
  const touches = p.touches.map((id) => ({ id, name: names.get(id) ?? id })).sort((a, b) => a.name.localeCompare(b.name))
  const ship = (d: string): 'lime' | undefined => (d.endsWith('preview') ? undefined : 'lime')
  return (
    <Pane>
      <PaneHead
        eyebrow="Selected · workflow"
        title={
          <PaneTitle className="flex items-center gap-2">
            <PipelineIcon kind={PIPELINE_KINDS[p.kind]} size={22} /> {p.name}
          </PaneTitle>
        }
      >
        <div className="flex flex-wrap gap-1.5">
          <Chip tone={p.kind === 'deploy' ? 'lime' : p.kind === 'checks' ? 'mocked' : undefined}>{PIPELINE_KINDS[p.kind]}</Chip>
          {p.deploys.map((d) => (
            <Chip key={d} tone={ship(d)}>
              {d}
            </Chip>
          ))}
        </div>
        {p.file && <PaneSub className="font-mono">{p.file}</PaneSub>}
        {web && p.file && (
          <div className="-ml-2 flex gap-1">
            <Button variant="ghost" size="sm" className="h-7 text-xs text-lime hover:text-lime" onClick={() => open(`${web}/blob/${branch ?? 'HEAD'}/${p.file}`)}>
              Open the file
              <ExternalLink />
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs text-lime hover:text-lime" onClick={() => open(`${web}/actions/workflows/${p.file.replace(/^.*\//, '')}`)}>
              Its runs
              <ExternalLink />
            </Button>
          </div>
        )}
      </PaneHead>

      <PaneBlock title="Runs on">
        <ul className="flex flex-col gap-1 text-[13px]">
          {p.triggers.length ? (
            p.triggers.map((t) => (
              <li key={t} className="flex items-center gap-2">
                <span className="size-1 rounded-full bg-muted-2" aria-hidden="true" />
                {t}
              </li>
            ))
          ) : (
            <li className="text-muted-foreground">No triggers found</li>
          )}
        </ul>
      </PaneBlock>

      {(p.deployments?.length || p.environments?.length) && (
        <PaneBlock title="Ships">
          <div className="flex flex-col gap-1.5 text-[13px]">
            {p.deployments?.length ? <span>{p.deployments.map((d) => deployments.get(d) ?? d).join(', ')}</span> : null}
            {p.environments?.length ? (
              <div className="flex flex-wrap gap-1.5">
                {p.environments.map((e) => (
                  <Chip key={e}>{environments.get(e) ?? e}</Chip>
                ))}
              </div>
            ) : null}
          </div>
        </PaneBlock>
      )}

      {p.notes && (
        <PaneBlock title="Notes">
          <p className="text-[13px] leading-relaxed text-text-2">{p.notes}</p>
        </PaneBlock>
      )}

      {p.jobs.length > 0 && (
        <PaneBlock title="Jobs">
        <ol className="flex flex-col">
          {p.jobs.map((j, i) => (
            <li key={j.id} className="relative flex gap-3 pb-3 last:pb-0">
              <span className="relative flex flex-col items-center">
                <span className="z-10 flex size-5 shrink-0 items-center justify-center rounded-full border bg-card font-mono text-[10px] text-muted-foreground">{i + 1}</span>
                {i < p.jobs.length - 1 && <span className="absolute top-5 bottom-[-12px] w-px bg-border" aria-hidden="true" />}
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 pt-px text-[13px]">
                <b className="font-semibold">{j.name}</b>
                {j.needs.length > 0 && <span className="text-xs text-muted-foreground">after {j.needs.map((n) => p.jobs.find((x) => x.id === n)?.name ?? n).join(', ')}</span>}
                {j.calls && <span className="text-xs text-muted-foreground">· runs {j.calls.replace(/^.*\//, '')}</span>}
                {j.deploys.map((d) => (
                  <Chip key={d} tone={ship(d)} className="h-4 px-1.5 text-[10px]">
                    {d}
                  </Chip>
                ))}
              </span>
            </li>
          ))}
        </ol>
        </PaneBlock>
      )}

      <PaneBlock title="Touches" meta={p.everything ? 'every change' : touches.length}>
        {p.everything ? (
          <PaneSub>It runs on any change in the repo (no paths filter narrows it), so it touches every node.</PaneSub>
        ) : touches.length ? (
          <div className="flex flex-wrap gap-1.5">
            {touches.map((t) => (
              <button key={t.id} type="button" className="h-6 cursor-pointer rounded-md border bg-card px-2 text-xs outline-none transition-colors hover:border-lime-dim hover:text-lime focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => onPick(t.id)}>
                {t.name}
              </button>
            ))}
          </div>
        ) : (
          <PaneSub>No node's folder matches what it watches or works in.</PaneSub>
        )}
      </PaneBlock>

      {p.paths.length > 0 && (
        <PaneBlock title="Watches">
          <ul className="overflow-hidden rounded-lg border bg-[var(--c-0c0c0c)] font-mono text-xs">
            {p.paths.map((x) => (
              <li key={x} className={cn('border-b border-[var(--c-1c1c1c)] px-3 py-1.5 [overflow-wrap:anywhere] last:border-b-0', x.startsWith('!') && 'text-muted-foreground')}>
                {x}
              </li>
            ))}
          </ul>
        </PaneBlock>
      )}
    </Pane>
  )
}
