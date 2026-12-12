import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { Environment } from '../../../shared/environments'
import { HOSTS, addressOf, deploymentsOf, type Deployment } from '../../../shared/deployments'
import type { ProjectConfig } from '../../../shared/types'
import { Wafer } from '../flow/EnvironmentStack'
import { MainIcon } from '../flow/TechIcons'
import { Pane, PaneBlock, PaneHead, PaneNote, PaneSub, PaneTitle, Prop, Props as PropList } from './pane'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

// A text field saved when it's left or on Enter (an address isn't saved half typed).
function Saved({ value, onSave, ...p }: { value: string; onSave: (v: string) => void; placeholder?: string; className?: string; 'aria-label': string; list?: string }): JSX.Element {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const save = (): void => void (text.trim() !== value && onSave(text.trim()))
  return <Input {...p} value={text} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} />
}

// A deployment picked on the map (grouped by deployment): what it is, its address in each environment, and
// what ships in it, each node's address built on it.
export default function DeploymentPanel({ deployment: d, project, environments, environment, onChange, onSelect }: { deployment: Deployment; project: ProjectConfig; environments: Environment[]; environment: Environment; onChange: (d: Deployment) => void; onSelect: (id: string) => void }): JSX.Element {
  const nodes = project.sections.filter((c) => deploymentsOf(c).includes(d.id))
  const setUrl = (env: string, u: string): void => {
    const urls = { ...(d.urls ?? {}) }
    const v = u.replace(/\/+$/, '')
    if (v) urls[env] = v
    else delete urls[env]
    onChange({ ...d, urls: Object.keys(urls).length ? urls : undefined })
  }
  return (
    <Pane>
      <PaneHead eyebrow="Deployment" title={<PaneTitle>{d.name}</PaneTitle>}>
        <PaneSub>Built and shipped as one{d.host ? `, on ${d.host}` : ''}. The nodes in it use its address, plus their own path.</PaneSub>
      </PaneHead>
      <PropList>
        <Prop label="Name">
          <Saved value={d.name} onSave={(name) => name && onChange({ ...d, name })} aria-label="Name" />
        </Prop>
        <Prop label="Host">
          <datalist id="deployment-hosts-pane">
            {HOSTS.map((h) => (
              <option key={h} value={h} />
            ))}
          </datalist>
          <Saved value={d.host ?? ''} onSave={(host) => onChange({ ...d, host: host || undefined })} list="deployment-hosts-pane" placeholder="Vercel, AWS…" aria-label="Host" />
        </Prop>
      </PropList>

      <PaneBlock title="Address" meta="in each environment">
        <div className="flex flex-col gap-2">
          {environments.map((e, i) => (
            <div key={e.id} className={cn('grid grid-cols-[20px_84px_1fr] items-center gap-2', e.id !== environment.id && 'opacity-80')}>
              <Wafer on={i === 0} width={18} />
              <span className={cn('truncate text-xs', e.id === environment.id ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{e.name}</span>
              <Saved value={d.urls?.[e.id] ?? ''} onSave={(u) => setUrl(e.id, u)} placeholder={`Not set: its address in ${e.name}`} className="font-mono text-xs" aria-label={`${d.name}'s address in ${e.name}`} />
            </div>
          ))}
        </div>
      </PaneBlock>

      <PaneBlock title="Ships" meta={`${nodes.length} ${nodes.length === 1 ? 'node' : 'nodes'}`}>
        {nodes.length ? (
          <div className="flex flex-col">
            {nodes.map((c) => {
              const at = addressOf(project, c, environment.id)
              return (
                <button key={c.id} type="button" className="flex cursor-pointer items-center gap-3 rounded-md px-1.5 py-2 text-left hover:bg-accent" onClick={() => onSelect(c.id)}>
                  <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[var(--c-1a1a1a)]">
                    <MainIcon tech={c.tech} size={16} />
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-[13px] font-medium">{c.name}</span>
                    <span className="truncate font-mono text-[11px] text-muted-foreground">
                      {at ? at.url : `no address in ${environment.name}`}
                      {at?.from === 'node' ? ' (its own)' : c.urlPath && !at ? ` · path ${c.urlPath}` : ''}
                    </span>
                  </span>
                  {at && <ExternalLink className="ml-auto size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        ) : (
          <PaneNote>Nothing in it yet: add nodes from their panes (Deployment).</PaneNote>
        )}
        <span className="text-xs text-muted-foreground">A node&apos;s path under this address (&quot;/api&quot;) is set in its own pane.</span>
      </PaneBlock>
    </Pane>
  )
}
