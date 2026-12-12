import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { randomBytes } from 'crypto'
import type { ConnectionSpec, ConnectionStatus } from '../shared/extensions'
import { log } from './log'

// Where a person types a plugin's secret (Sentry's token) when Claude asks for one: MCP's URL mode
// elicitation (spec 2025-11-25). The secret never passes through Claude, the MCP client or the bridge:
// Claude's client opens this page, the person types it here, and it goes straight to the encrypted store.
//  - Floodlight's own page, on 127.0.0.1 only, on its own random port (not the MCP endpoint's).
//  - Each link is for one connection, unguessable, used once, and gone after 10 minutes.
//  - The Host must be this server (no DNS rebinding); a POST must come from this page's own origin.
//  - Nothing loads from anywhere else (a strict Content-Security-Policy), and the secret is never logged.

const TTL = 10 * 60 * 1000
const MAX_TRIES = 5
const MAX_BODY = 64 * 1024

interface Pending {
  connection: string
  service: string
  spec: ConnectionSpec
  expires: number
  tries: number
}
export interface ConnectRequest {
  elicitationId: string
  url: string
}
type Connect = (id: string, values: Record<string, string>) => Promise<ConnectionStatus | { error: string }>

export class ConnectPages {
  private server: Server | null = null
  private port = 0
  private pending = new Map<string, Pending>()
  constructor(
    private connect: Connect,
    private onConnected: (connection: string) => void = () => {}
  ) {}

  get origin(): string {
    return `http://127.0.0.1:${this.port}`
  }

  async start(): Promise<void> {
    if (this.server) return
    const server = createServer((req, res) => void this.handle(req, res).catch(() => this.page(res, 500, 'Something went wrong', '<p>Try again from Claude.</p>')))
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = server.address()
    this.port = typeof addr === 'object' && addr ? addr.port : 0
    this.server = server
  }

  stop(): void {
    this.server?.close()
    this.server = null
    this.pending.clear()
  }

  // A one-time link for this connection, for Claude's client to open.
  async request(connection: string, service: string, spec: ConnectionSpec): Promise<ConnectRequest> {
    await this.start()
    const now = Date.now()
    for (const [k, p] of this.pending) if (p.expires < now) this.pending.delete(k)
    const elicitationId = randomBytes(24).toString('base64url')
    this.pending.set(elicitationId, { connection, service, spec, expires: now + TTL, tries: 0 })
    log.info(`connect: link made for ${connection}`)
    return { elicitationId, url: `${this.origin}/connect/${elicitationId}` }
  }

  private live(id: string): Pending | undefined {
    const p = this.pending.get(id)
    if (p && p.expires < Date.now()) this.pending.delete(id)
    return p && p.expires >= Date.now() ? p : undefined
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.headers.host !== `127.0.0.1:${this.port}`) return this.page(res, 421, 'Wrong address', '<p>Open the link exactly as Claude gave it.</p>')
    const m = /^\/connect\/([A-Za-z0-9_-]{20,64})$/.exec((req.url ?? '').split('?')[0])
    const p = m ? this.live(m[1]) : undefined
    if (!m || !p) return this.page(res, 404, 'This link has expired', '<p>Links work once and for 10 minutes. Ask Claude again, or connect it in Floodlight: the workspace configuration → Extensions → Configure.</p>')

    if (req.method === 'GET') return this.form(res, m[1], p)
    if (req.method !== 'POST') return this.page(res, 405, 'Not allowed', '')
    if (req.headers.origin !== this.origin) return this.page(res, 403, 'Refused', '<p>The form has to be sent from this page.</p>')

    let raw = ''
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > MAX_BODY) return this.page(res, 413, 'Too large', '')
    }
    const body = new URLSearchParams(raw)
    const values = Object.fromEntries(p.spec.fields.map((f) => [f.key, body.get(f.key) ?? '']))
    const r = await this.connect(p.connection, values)
    if ('error' in r) {
      p.tries += 1
      if (p.tries >= MAX_TRIES) this.pending.delete(m[1])
      log.info(`connect: ${p.connection} refused (${p.tries})`)
      return p.tries >= MAX_TRIES ? this.page(res, 400, 'Too many tries', `<p>${esc(r.error)}</p><p>Ask Claude for a new link.</p>`) : this.form(res, m[1], p, r.error, values)
    }
    this.pending.delete(m[1])
    log.info(`connect: ${p.connection} connected`)
    this.onConnected(p.connection)
    return this.page(res, 200, `Connected to ${p.service}`, `<p class="ok">${esc(r.summary ?? 'Connected.')}</p><p>Kept on this device, encrypted. You can close this tab and go back to Claude.</p>`)
  }

  private form(res: ServerResponse, id: string, p: Pending, error?: string, given?: Record<string, string>): void {
    const fields = p.spec.fields
      .map((f) => {
        const v = f.secret ? '' : (given?.[f.key] ?? f.default ?? '')
        return `<label>${esc(f.label)}${f.optional ? ' <span class="dim">(optional)</span>' : ''}<input name="${esc(f.key)}" type="${f.secret ? 'password' : 'text'}" autocomplete="off" value="${esc(v)}" placeholder="${esc(f.placeholder ?? '')}"${f.optional ? '' : ' required'}></label>`
      })
      .join('')
    this.page(
      res,
      error ? 400 : 200,
      `Connect ${p.service}`,
      `<p>Claude asked to connect ${esc(p.service)} for Floodlight. What you type here goes to Floodlight on this device, encrypted; Claude never sees it.</p>
<form method="post" action="/connect/${id}">${fields}${error ? `<p class="bad">${esc(error)}</p>` : ''}<button type="submit">Connect</button></form>
<p class="dim">${esc(p.spec.help)}</p>`
    )
  }

  private page(res: ServerResponse, status: number, title: string, body: string): void {
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff'
    })
    res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)} · Floodlight</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0a;color:#ededed;font:14px/1.5 system-ui,sans-serif}
main{width:min(460px,90vw);padding:28px;border:1px solid #2a2a2a;border-radius:12px;background:#111}
h1{font-size:18px;margin:0 0 8px}.brand{color:#c8f169;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
label{display:flex;flex-direction:column;gap:4px;margin:12px 0;font-size:12px;color:#a1a1a1}
input{background:#0a0a0a;border:1px solid #2f2f2f;border-radius:6px;color:#ededed;padding:8px 10px;font:inherit}input:focus{outline:none;border-color:#c8f169}
button{margin-top:8px;background:#c8f169;color:#0a0a0a;border:0;border-radius:6px;padding:8px 16px;font:600 13px system-ui;cursor:pointer}
.dim{color:#8a8a8a;font-size:12px}.bad{color:#f87171}.ok{color:#c8f169}
</style></head><body><main><div class="brand">Floodlight</div><h1>${esc(title)}</h1>${body}</main></body></html>`)
  }
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
