import { useEffect, useState } from 'react'
import { Check, ChevronRight, Copy } from 'lucide-react'
import type { ClaudeLink, McpInfo, Settings } from '../../../shared/types'
import { Note, Section } from './page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'

const pre = 'w-full overflow-x-auto rounded-md border bg-[var(--c-0c0c0c)] p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-all text-text-2'

const TOOLS: [string, string][] = [
  ['Read the map', 'groups, nodes, their types and stacks, tests and coverage'],
  ['Change nodes', 'add, rename, move to another group, set type and stack, remove'],
  ['Change groups', 'add your own, rename, describe, delete']
]

const STATUS: Record<ClaudeLink, { text: string; tone: 'default' | 'warn' | 'outline' }> = {
  added: { text: 'Connected', tone: 'default' },
  outdated: { text: 'Needs updating', tone: 'warn' },
  missing: { text: 'Not added', tone: 'outline' },
  unavailable: { text: 'Not installed', tone: 'outline' }
}

function CopyButton({ text, label }: { text: string; label: string }): JSX.Element {
  const [done, setDone] = useState(false)
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        void navigator.clipboard.writeText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1500)
      }}
    >
      {done ? <Check /> : <Copy />}
      {done ? 'Copied' : label}
    </Button>
  )
}

// One Claude: whether it has Floodlight, a button that adds it, and the way to do it by hand.
function Client(props: { name: string; link: ClaudeLink; busy: boolean; onAdd: () => void; onRemove: () => void; after?: string; extra?: JSX.Element; manual: JSX.Element }): JSX.Element {
  const s = STATUS[props.link]
  const can = props.link !== 'unavailable'
  return (
    <Card className="gap-3 py-4">
      <CardHeader>
        <CardTitle>{props.name}</CardTitle>
        <CardAction>
          <Badge variant={s.tone}>{s.text}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {props.link === 'added' ? (
            <Button variant="outline" size="sm" disabled={props.busy} onClick={props.onRemove}>
              Remove
            </Button>
          ) : (
            <Button size="sm" disabled={props.busy || !can} onClick={props.onAdd}>
              {props.busy ? 'Working…' : props.link === 'outdated' ? 'Update' : `Add to ${props.name}`}
            </Button>
          )}
          {props.extra}
        </div>
        {props.after && props.link === 'added' && <Note>{props.after}</Note>}
        <details className="group text-xs text-muted-foreground">
          <summary className="flex cursor-pointer list-none items-center gap-1 select-none hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
            Set it up by hand
          </summary>
          <div className="mt-2 flex flex-col items-start gap-2">{props.manual}</div>
        </details>
      </CardContent>
    </Card>
  )
}

// Settings → Claude: the local MCP server, and connecting Claude Code and Claude Desktop to it.
export default function ClaudeSettings({ settings, onChange }: { settings: Settings | null; onChange: (s: Settings) => void }): JSX.Element {
  const [info, setInfo] = useState<McpInfo | null>(null)
  const [busy, setBusy] = useState<'code' | 'desktop' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const enabled = settings?.mcp.enabled ?? true
  useEffect(() => {
    const load = (): void => void window.floodlight.getMcpInfo().then(setInfo)
    load()
    window.addEventListener('focus', load) // added or removed in a terminal meanwhile
    return () => window.removeEventListener('focus', load)
  }, [enabled])

  const link = async (target: 'code' | 'desktop', remove = false): Promise<void> => {
    setBusy(target)
    setError(null)
    const r = await window.floodlight.linkClaude(target, remove)
    setInfo(r)
    if (r.error) setError(r.error)
    setBusy(null)
  }

  return (
    <Section
      title="Claude"
      description="Let Claude read and change this map through a local MCP server. Only programs on this machine can connect, and it never touches your repo."
      action={<Switch checked={enabled} title={enabled ? 'On' : 'Off'} aria-label="Claude's MCP server" onCheckedChange={async (on) => onChange(await window.floodlight.saveSettings({ mcp: { enabled: on } }))} />}
    >
      {enabled && info && (
        <>
          <div className="grid grid-cols-3 gap-2 max-wide:grid-cols-1">
            {TOOLS.map(([t, d]) => (
              <div key={t} className="flex flex-col gap-1 rounded-lg border bg-card px-3.5 py-3">
                <span className="text-[13px] font-medium">{t}</span>
                <span className="text-xs leading-relaxed text-muted-foreground">{d}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 max-[1100px]:grid-cols-1">
            <Client
              name="Claude Code"
              link={info.links.code}
              busy={busy === 'code'}
              onAdd={() => void link('code')}
              onRemove={() => void link('code', true)}
              after="Start a new Claude Code session (or run /mcp) to load the tools."
              manual={
                <>
                  <span>Run this once in a terminal:</span>
                  <pre className={pre}>{info.codeCommand}</pre>
                  <CopyButton text={info.codeCommand} label="Copy command" />
                </>
              }
            />
            <Client
              name="Claude Desktop"
              link={info.links.desktop}
              busy={busy === 'desktop'}
              onAdd={() => void link('desktop')}
              onRemove={() => void link('desktop', true)}
              after="Quit Claude Desktop fully (from the tray too) and open it again to load the tools."
              extra={
                info.links.desktopConfig ? (
                  <Button variant="outline" size="sm" onClick={() => window.floodlight.openClaudeDesktopConfig()}>
                    Open config file
                  </Button>
                ) : undefined
              }
              manual={
                <>
                  <span>
                    Add this inside <code className="font-mono text-foreground">mcpServers</code> in{' '}
                    <code className="font-mono break-all text-foreground">{info.links.desktopConfig ?? '%APPDATA%\\Claude\\claude_desktop_config.json'}</code>, then restart Claude Desktop:
                  </span>
                  <pre className={pre}>{info.desktopEntry}</pre>
                  <CopyButton text={info.desktopEntry} label="Copy entry" />
                </>
              }
            />
          </div>

          {error && <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}
          <Note>
            <span className={info.running ? 'text-lime' : 'text-warn'}>{info.running ? 'Running.' : 'Not running.'}</span> Floodlight must be open for Claude's tools to answer. Try: “Put Postgres, DynamoDB and S3 in a Storage group.”
          </Note>
        </>
      )}
    </Section>
  )
}
