import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import type { Environment } from '../../../shared/environments'
import { Section } from './page'
import { Wafer } from '../flow/EnvironmentStack'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

// The workspace's environments, as the stack they make: Production on top, down to Dev. Order matters:
// it's the order of the picker on the map. Each one has its name in Sentry, for its errors.
export default function EnvironmentsEditor({ environments, leftOut, onChange }: { environments: Environment[]; leftOut: (id: string) => number; onChange: (e: Environment[]) => void }): JSX.Element {
  const set = (i: number, patch: Partial<Environment>): void => onChange(environments.map((e, j) => (j === i ? { ...e, ...patch } : e)))
  const move = (i: number, by: number): void => {
    const next = [...environments]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    onChange(next)
  }
  const add = (): void => {
    const taken = new Set(environments.map((e) => e.id))
    let n = environments.length + 1
    while (taken.has(`env-${n}`)) n++
    onChange([...environments, { id: environments.length ? `env-${n}` : 'default', name: environments.length ? 'New environment' : 'Production' }]) // the first keeps the data filed under 'default'
  }
  return (
    <Section
      title="Environments"
      description="Where the product runs, from the top of the stack (Production) down. The map shows one at a time: leave a node or a line out of an environment in its pane. Everyone on the workspace shares these."
    >
      {environments.length > 0 && (
      <div className="overflow-hidden rounded-lg border">
        <div className="grid grid-cols-[34px_1fr_1fr_90px_96px] items-center gap-3 border-b bg-white/[0.02] px-3 py-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          <span />
          <span>Name</span>
          <span title="Its name in Sentry, for its errors">In Sentry</span>
          <span>Left out</span>
          <span />
        </div>
        {environments.map((e, i) => (
          <div key={e.id} className="grid grid-cols-[34px_1fr_1fr_90px_96px] items-center gap-3 border-b px-3 py-2 last:border-b-0">
            <Wafer on={i === 0} width={24} />
            <Input value={e.name} onChange={(v) => set(i, { name: v.target.value })} aria-label="Name" />
            <Input value={e.sentry ?? ''} onChange={(v) => set(i, { sentry: v.target.value.trim() || undefined })} placeholder="all of them" className="font-mono text-xs" aria-label="Its name in Sentry" />
            <span className="text-[13px] text-muted-foreground">{leftOut(e.id) ? `${leftOut(e.id)} nodes` : '–'}</span>
            <span className="flex justify-end gap-0.5">
              <Button variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${e.name} up`} title="Up the stack">
                <ArrowUp />
              </Button>
              <Button variant="ghost" size="icon-sm" disabled={i === environments.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${e.name} down`} title="Down the stack">
                <ArrowDown />
              </Button>
              <Button variant="ghost" size="icon-sm" onClick={() => onChange(environments.filter((_, j) => j !== i))} aria-label={`Remove ${e.name}`} title="Remove">
                <Trash2 />
              </Button>
            </span>
          </div>
        ))}
      </div>
      )}
      <Button variant="outline" size="sm" className="self-start" onClick={add}>
        <Plus />
        Add an environment
      </Button>
    </Section>
  )
}
