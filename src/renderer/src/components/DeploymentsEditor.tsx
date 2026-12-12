import { Plus, Trash2 } from 'lucide-react'
import type { Environment } from '../../../shared/environments'
import { HOSTS, deploymentId, deploymentsOf, type Deployment } from '../../../shared/deployments'
import type { ProjectConfig } from '../../../shared/types'
import { Section } from './page'
import { Wafer } from '../flow/EnvironmentStack'
import TechIcons from '../flow/TechIcons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

// The workspace's deployments: what's built and shipped as a unit (each Vercel project, each stack). Each
// has its host and its base address in each environment; the nodes in it build their addresses on that.
// Which nodes ship in which is set on the node (its pane), or by Claude.
export default function DeploymentsEditor({ project, environments, onChange }: { project: ProjectConfig; environments: Environment[]; onChange: (p: ProjectConfig) => void }): JSX.Element {
  const all = project.deployments ?? []
  const set = (id: string, patch: Partial<Deployment>): void => onChange({ ...project, deployments: all.map((d) => (d.id === id ? { ...d, ...patch } : d)) })
  const setUrl = (d: Deployment, env: string, u: string): void => {
    const urls = { ...(d.urls ?? {}) }
    if (u.trim()) urls[env] = u.trim()
    else delete urls[env]
    set(d.id, { urls: Object.keys(urls).length ? urls : undefined })
  }
  const remove = (id: string): void =>
    onChange({
      ...project,
      deployments: all.filter((d) => d.id !== id),
      sections: project.sections.map((c) => {
        if (!deploymentsOf(c).includes(id)) return c
        const rest = deploymentsOf(c).filter((x) => x !== id)
        return { ...c, deployments: rest.length ? rest : undefined }
      })
    })
  const add = (): void => onChange({ ...project, deployments: [...all, { id: deploymentId('New deployment', all.map((d) => d.id)), name: 'New deployment' }] })
  return (
    <Section
      title="Deployments"
      description="What's built and shipped as a unit: each Vercel project, Lambda stack or Worker. Two Vercel projects are two deployments, even from one repo. Give each its address in every environment once; the nodes in it use that, plus their own path. Put a node in one from its pane; a shared package can be in several."
    >
      <datalist id="deployment-hosts">
        {HOSTS.map((h) => (
          <option key={h} value={h} />
        ))}
      </datalist>
      {all.map((d) => {
        const nodes = project.sections.filter((c) => deploymentsOf(c).includes(d.id))
        return (
          <div key={d.id} className="flex flex-col gap-3 rounded-lg border px-4 py-3.5">
            <div className="flex items-center gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[var(--c-1a1a1a)]">{d.host ? <TechIcons tech={{ stack: [d.host] }} size={16} /> : null}</span>
              <Input value={d.name} onChange={(e) => set(d.id, { name: e.target.value })} aria-label="Name" className="max-w-xs font-semibold" />
              <Input value={d.host ?? ''} onChange={(e) => set(d.id, { host: e.target.value.trim() || undefined })} list="deployment-hosts" placeholder="Host: Vercel, AWS…" aria-label="Host" className="max-w-40" />
              <Button variant="ghost" size="icon-sm" className="ml-auto" onClick={() => remove(d.id)} title="Remove it (its nodes stay on the map)" aria-label={`Remove ${d.name}`}>
                <Trash2 />
              </Button>
            </div>
            <div className="grid grid-cols-[24px_110px_1fr] items-center gap-x-3 gap-y-2">
              {environments.map((e, i) => (
                <div key={e.id} className="contents">
                  <Wafer on={i === 0} width={20} />
                  <span className="text-xs text-muted-foreground">{e.name}</span>
                  <Input
                    defaultValue={d.urls?.[e.id] ?? ''}
                    key={`${d.id}:${e.id}:${d.urls?.[e.id] ?? ''}`}
                    onBlur={(v) => v.target.value.trim().replace(/\/+$/, '') !== (d.urls?.[e.id] ?? '') && setUrl(d, e.id, v.target.value.replace(/\/+$/, ''))}
                    placeholder={`Not set: its address in ${e.name}`}
                    className="font-mono text-xs"
                    aria-label={`${d.name}'s address in ${e.name}`}
                  />
                </div>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">{nodes.length ? `Ships ${nodes.map((c) => c.name + (c.urlPath ? ` (${c.urlPath})` : '')).join(', ')}` : 'No nodes in it yet: add them from their panes.'}</span>
          </div>
        )
      })}
      <div>
        <Button variant="outline" size="sm" onClick={add}>
          <Plus />
          New deployment
        </Button>
      </div>
    </Section>
  )
}
