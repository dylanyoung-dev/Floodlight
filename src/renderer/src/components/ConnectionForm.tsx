import { useState } from 'react'
import { Lock, Unplug } from 'lucide-react'
import type { ConnectionSpec, ConnectionStatus } from '../../../shared/extensions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

// A plugin's connection to its service, from the fields it declares. Checked against the service before
// it's kept, on this device only and encrypted; secret fields never come back to the window.
export default function ConnectionForm({ spec, service, status, onStatus }: { spec: ConnectionSpec; service: string; status: ConnectionStatus | undefined; onStatus: (s: ConnectionStatus) => void }): JSX.Element {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(spec.fields.map((f) => [f.key, status?.values?.[f.key] ?? f.default ?? ''])))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(!status?.connected)
  const missing = spec.fields.some((f) => !f.optional && !(values[f.key] ?? '').trim())

  const connect = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const r = await window.floodlight.connect(spec.id, values)
    setBusy(false)
    if ('error' in r) return setError(r.error)
    setValues((v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, spec.fields.find((f) => f.key === k)?.secret ? '' : x])))
    setEditing(false)
    onStatus(r)
  }
  const disconnect = async (): Promise<void> => {
    onStatus(await window.floodlight.disconnect(spec.id))
    setEditing(true)
  }

  if (status?.connected && !editing)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span className="size-2 rounded-full bg-lime" />
        <span className="text-[13px]">
          Connected to {service}
          {status.summary && <span className="text-muted-foreground"> · {status.summary}</span>}
        </span>
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Lock className="size-3" />
          On this device, encrypted
        </span>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            Change
          </Button>
          <Button variant="outline" size="sm" onClick={() => void disconnect()}>
            <Unplug />
            Disconnect
          </Button>
        </div>
      </div>
    )

  return (
    <form
      className="flex max-w-2xl flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!missing && !busy) void connect()
      }}
    >
      <div className="grid grid-cols-[140px_1fr] items-center gap-x-3 gap-y-2">
        {spec.fields.map((f) => (
          <label key={f.key} className="contents">
            <span className="text-xs text-muted-foreground">
              {f.label}
              {f.optional && <span className="opacity-60"> (optional)</span>}
            </span>
            <Input
              type={f.secret ? 'password' : 'text'}
              autoComplete="off"
              value={values[f.key] ?? ''}
              placeholder={f.secret && status?.connected ? 'Kept: give a new one to replace it' : f.placeholder}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{spec.help}</p>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={busy || missing}>
          {busy ? 'Checking…' : status?.connected ? 'Save' : 'Connect'}
        </Button>
        {status?.connected && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        )}
        {error && <span className="text-xs text-bad">{error}</span>}
      </div>
    </form>
  )
}
