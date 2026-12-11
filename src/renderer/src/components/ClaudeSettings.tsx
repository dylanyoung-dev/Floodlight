import { useEffect, useState } from 'react'
import type { ClaudeLink, McpInfo, Settings } from '../../../shared/types'

const TOOLS: [string, string][] = [
  ['Read the map', 'groups, nodes, their types and stacks, tests and coverage'],
  ['Change nodes', 'add, rename, move to another group, set type and stack, remove'],
  ['Change groups', 'add your own, rename, describe, delete']
]

const STATUS: Record<ClaudeLink, { text: string; tone: string }> = {
  added: { text: 'Connected', tone: 'ok' },
  outdated: { text: 'Needs updating', tone: 'warn' },
  missing: { text: 'Not added', tone: 'off' },
  unavailable: { text: 'Not installed', tone: 'off' }
}

function Copy({ text, label }: { text: string; label: string }): JSX.Element {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className="btn"
      onClick={() => {
        void navigator.clipboard.writeText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1500)
      }}
    >
      {done ? 'Copied' : label}
    </button>
  )
}

// One Claude: whether it has Floodlight, a button that adds it, and the way to do it by hand.
function Client(props: { name: string; link: ClaudeLink; busy: boolean; onAdd: () => void; onRemove: () => void; after?: string; extra?: JSX.Element; manual: JSX.Element }): JSX.Element {
  const s = STATUS[props.link]
  const can = props.link !== 'unavailable'
  return (
    <div className="claude-client">
      <div className="claude-client-head">
        <b>{props.name}</b>
        <span className={`claude-status ${s.tone}`}>{s.text}</span>
      </div>
      <div className="claude-client-actions">
        {props.link === 'added' ? (
          <button type="button" className="btn" disabled={props.busy} onClick={props.onRemove}>
            Remove
          </button>
        ) : (
          <button type="button" className="btn primary" disabled={props.busy || !can} onClick={props.onAdd}>
            {props.busy ? 'Working…' : props.link === 'outdated' ? 'Update' : `Add to ${props.name}`}
          </button>
        )}
        {props.extra}
      </div>
      {props.after && props.link === 'added' && <p className="muted small">{props.after}</p>}
      <details className="claude-manual">
        <summary>Set it up by hand</summary>
        {props.manual}
      </details>
    </div>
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
    <section className="setting claude">
      <div className="claude-head">
        <div>
          <h3>Claude</h3>
          <p className="muted">Let Claude read and change this map through a local MCP server. Only programs on this machine can connect, and it never touches your repo.</p>
        </div>
        <label className="switch" title={enabled ? 'On' : 'Off'}>
          <input type="checkbox" checked={enabled} onChange={async (e) => onChange(await window.floodlight.saveSettings({ mcp: { enabled: e.target.checked } }))} />
          <span />
        </label>
      </div>

      {enabled && info && (
        <>
          <div className="claude-what">
            {TOOLS.map(([t, d]) => (
              <div key={t}>
                <b>{t}</b>
                <span className="muted">{d}</span>
              </div>
            ))}
          </div>

          <div className="claude-clients">
            <Client
              name="Claude Code"
              link={info.links.code}
              busy={busy === 'code'}
              onAdd={() => void link('code')}
              onRemove={() => void link('code', true)}
              after="Start a new Claude Code session (or run /mcp) to load the tools."
              manual={
                <>
                  <p className="muted small">Run this once in a terminal:</p>
                  <pre className="mcp-config mono">{info.codeCommand}</pre>
                  <Copy text={info.codeCommand} label="Copy command" />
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
                  <button type="button" className="btn" onClick={() => window.floodlight.openClaudeDesktopConfig()}>
                    Open config file
                  </button>
                ) : undefined
              }
              manual={
                <>
                  <p className="muted small">
                    Add this inside <span className="mono">mcpServers</span> in{' '}
                    <span className="mono">{info.links.desktopConfig ?? '%APPDATA%\\Claude\\claude_desktop_config.json'}</span>, then restart Claude Desktop:
                  </p>
                  <pre className="mcp-config mono">{info.desktopEntry}</pre>
                  <Copy text={info.desktopEntry} label="Copy entry" />
                </>
              }
            />
          </div>

          {error && <p className="claude-error">{error}</p>}
          <p className="muted small">
            {info.running ? 'Running.' : 'Not running.'} Floodlight must be open for Claude’s tools to answer. Try: “Put Postgres, DynamoDB and S3 in a Storage group.”
          </p>
        </>
      )}
    </section>
  )
}
