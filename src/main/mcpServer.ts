import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { randomBytes, timingSafeEqual } from 'crypto'
import { rmSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { NeedsConnection, callMapTool, type MapOps } from './mapTools'
import type { ConnectRequest } from './connectPage'
import { PROMPTS, RESOURCES, promptText, skillText, type WorkspaceOps } from './workspaceTools'
import { INSTRUCTIONS, TOOLS, describeAction, runAction, searchActions } from './actions'
import { log } from './log'

// An MCP server for Claude (Claude Desktop or Claude Code): the active project's architectural map, its
// groups and nodes (sections) and their types, to read and change. The same setup as Night Shift's:
// Claude starts local MCP servers as a command over stdio, so it runs the small bridge in
// resources/mcp-bridge.cjs, which passes each message to this endpoint. The endpoint:
//  - listens on 127.0.0.1 only, on a random port, with a token made at each start;
//  - refuses requests with an Origin header (a web page in a browser), or without the token;
//  - writes { port, token, pid } to mcp.json in the app's data folder for the bridge, and removes it on stop.
// Changes go through the app's own saves (routed to the workspace's levels, see shared/workspace.ts), so
// the window shows them at once. It writes to a repo only through open_pull_request, as a pull request.

const PROTOCOL = '2025-11-25'
const MAX_BODY = 1024 * 1024
type Args = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
// run_action's arguments, also when a client sends them as a JSON string.
const parsed = (v: unknown): unknown => {
  if (typeof v !== 'string') return v ?? {}
  try {
    return JSON.parse(v)
  } catch {
    return v
  }
}

export class McpServer {
  private server: Server | null = null
  private token = ''
  constructor(
    private ops: MapOps &
      WorkspaceOps & {
        version: string
        afterCall?: () => void
        // A one-time link to Floodlight's own page for a plugin's secret (URL mode elicitation).
        connectLink?: (e: NeedsConnection) => Promise<ConnectRequest>
        // For a client without URL mode: the plugin's Configure, opened in the Floodlight window.
        openConfigure?: (plugin: string) => boolean // false: no window to show it in
      },
    private infoFile: string
  ) {}

  get running(): boolean {
    return !!this.server
  }

  async start(): Promise<void> {
    if (this.server) return
    this.token = randomBytes(24).toString('hex')
    const server = createServer((req, res) => void this.handle(req, res))
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    this.server = server
    writeFileSync(this.infoFile, JSON.stringify({ port, token: this.token, pid: process.pid }), { mode: 0o600 })
    // The tools, prompts and the mapping skill, kept after quitting, so the bridge can offer them while the app is closed.
    writeFileSync(join(dirname(this.infoFile), 'mcp-tools.json'), JSON.stringify({ tools: TOOLS, prompts: PROMPTS, resources: RESOURCES, skill: skillText() }))
    log.info(`mcp: listening on 127.0.0.1:${port} (local only, for Claude)`)
  }

  stop(): void {
    this.server?.close()
    this.server = null
    try {
      rmSync(this.infoFile, { force: true })
    } catch {
      /* gone already */
    }
  }

  // The four tools. A name from an older tool list (a session started before the actions) runs as that action.
  private async call(name: string, args: Args): Promise<unknown> {
    if (name === 'get_map') return callMapTool(this.ops, name, args)
    if (name === 'search_actions') return searchActions(str(args.query))
    if (name === 'describe_action') return describeAction(str(args.name))
    if (name === 'run_action') return runAction(this.ops, str(args.name), parsed(args.arguments))
    return runAction(this.ops, name, args)
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const send = (status: number, body?: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(body === undefined ? '' : JSON.stringify(body))
    }
    if (req.headers.origin) return send(403, { error: 'Not for browsers.' })
    const auth = String(req.headers.authorization ?? '')
    const given = Buffer.from(auth.startsWith('Bearer ') ? auth.slice(7) : '')
    const want = Buffer.from(this.token)
    if (given.length !== want.length || !timingSafeEqual(given, want)) return send(401, { error: 'Bad token.' })
    if (req.method !== 'POST' || req.url !== '/mcp') return send(404, { error: 'Not found.' })

    let raw = ''
    let size = 0
    for await (const chunk of req) {
      size += (chunk as Buffer).length
      if (size > MAX_BODY) return send(413, { error: 'Too large.' })
      raw += chunk
    }
    let msg: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Args }
    try {
      msg = JSON.parse(raw)
    } catch {
      return send(200, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
    }
    if (msg.id === undefined) return send(202) // a notification: nothing to answer
    const reply = (result: unknown): void => send(200, { jsonrpc: '2.0', id: msg.id, result })
    const fail = (code: number, message: string, data?: unknown): void => send(200, { jsonrpc: '2.0', id: msg.id, error: { code, message, ...(data ? { data } : {}) } })
    // The bridge says what the client can do: 'url' when it declared URL mode elicitation.
    const canUrl = String(req.headers['x-floodlight-elicitation'] ?? '').split(',').includes('url')

    switch (msg.method) {
      case 'initialize':
        return reply({
          protocolVersion: str(msg.params?.protocolVersion) || PROTOCOL,
          capabilities: { tools: { listChanged: true }, prompts: {}, resources: {} },
          serverInfo: { name: 'floodlight', version: this.ops.version },
          instructions: INSTRUCTIONS
        })
      case 'ping':
        return reply({})
      case 'tools/list':
        return reply({ tools: TOOLS })
      case 'prompts/list':
        return reply({ prompts: PROMPTS })
      case 'prompts/get': {
        const name = str(msg.params?.name)
        const p = PROMPTS.find((x) => x.name === name)
        if (!p) return fail(-32602, `No prompt "${name}".`)
        const args = (msg.params?.arguments ?? {}) as Record<string, string>
        const missing = p.arguments.filter((x) => x.required && !str(args[x.name]))
        if (missing.length) return fail(-32602, `The prompt needs ${missing.map((x) => x.name).join(', ')}.`)
        return reply({ description: p.description, messages: [{ role: 'user', content: { type: 'text', text: promptText(this.ops.info(), name, args) } }] })
      }
      case 'resources/list':
        return reply({ resources: RESOURCES })
      case 'resources/read': {
        const uri = str(msg.params?.uri)
        if (uri === 'floodlight://skill/floodlight-mapping') return reply({ contents: [{ uri, mimeType: 'text/markdown', text: skillText() }] })
        if (uri === 'floodlight://settings') return reply({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(this.ops.info(), null, 1) }] })
        return fail(-32602, `No resource "${uri}".`)
      }
      case 'tools/call': {
        const name = str(msg.params?.name)
        const args = (msg.params?.arguments ?? {}) as Args
        try {
          const out = await this.call(name, args)
          this.ops.afterCall?.()
          return reply({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }] })
        } catch (err) {
          if (err instanceof NeedsConnection) {
            if (canUrl && this.ops.connectLink) {
              // URL mode elicitation (MCP 2025-11-25): the client opens Floodlight's page; the secret never comes through here.
              const { url, elicitationId } = await this.ops.connectLink(err)
              const message = `Connect ${err.service} for Floodlight. You type the token on Floodlight's own page, on this device; Claude never sees it.`
              return fail(-32042, `${err.service} needs to be connected on this device.`, { elicitations: [{ mode: 'url', elicitationId, url, message }] })
            }
            // Without URL mode: say where to set it in Floodlight, and open it there when the window is up.
            const shown = this.ops.openConfigure?.(err.plugin) ?? false
            const where = `in Floodlight: workspace configuration → Extensions → ${err.service} → Configure`
            return reply({
              content: [{ type: 'text', text: `${err.service} isn't connected on this device. Ask the person to set it ${where}${shown ? ' (Floodlight has opened it in its window)' : ''}. The secret goes into Floodlight there, on this device, encrypted. Then run connect_service again (run_action) to check. Never ask them for the token or accept one in the chat.` }],
              isError: true
            })
          }
          return reply({ content: [{ type: 'text', text: (err as Error).message }], isError: true })
        }
      }
      default:
        return fail(-32601, `Method not found: ${msg.method}`)
    }
  }
}
