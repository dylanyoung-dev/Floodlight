import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { randomBytes, timingSafeEqual } from 'crypto'
import { rmSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { MAP_TOOLS, callMapTool, type MapOps } from './mapTools'
import { log } from './log'

// An MCP server for Claude (Claude Desktop or Claude Code): the active project's architectural map, its
// groups and nodes (sections) and their types, to read and change. The same setup as Night Shift's:
// Claude starts local MCP servers as a command over stdio, so it runs the small bridge in
// resources/mcp-bridge.cjs, which passes each message to this endpoint. The endpoint:
//  - listens on 127.0.0.1 only, on a random port, with a token made at each start;
//  - refuses requests with an Origin header (a web page in a browser), or without the token;
//  - writes { port, token, pid } to mcp.json in the app's data folder for the bridge, and removes it on stop.
// Changes go through the app's own saves (the project configuration and layout.json), so the window
// shows them at once. It never touches the repo.

const PROTOCOL = '2025-06-18'
const MAX_BODY = 1024 * 1024
type Args = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

export class McpServer {
  private server: Server | null = null
  private token = ''
  constructor(
    private ops: MapOps & { version: string },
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
    // The tool list, kept after quitting, so the bridge can list the tools while the app is closed.
    writeFileSync(join(dirname(this.infoFile), 'mcp-tools.json'), JSON.stringify({ tools: MAP_TOOLS }))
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
    const fail = (code: number, message: string): void => send(200, { jsonrpc: '2.0', id: msg.id, error: { code, message } })

    switch (msg.method) {
      case 'initialize':
        return reply({
          protocolVersion: str(msg.params?.protocolVersion) || PROTOCOL,
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: 'floodlight', version: this.ops.version },
          instructions:
            "Floodlight's architectural map of the active project: groups, and the nodes (sections of the platform) in them, each with a type and a stack, test counts and coverage. Start with get_map; get_node_types lists the types and services. create_node, update_node, remove_node, create_group, update_group and delete_group change the map, link_nodes and unlink_nodes draw or remove the lines between nodes (and describe them), and set_node_schema gives a database its schema (read it from migrations, models or infrastructure code and convert it), drawn as its own level; the Floodlight window shows changes at once. Moving a node into one of Floodlight's groups changes its layer; groups you add only change the map."
        })
      case 'ping':
        return reply({})
      case 'tools/list':
        return reply({ tools: MAP_TOOLS })
      case 'tools/call': {
        const name = str(msg.params?.name)
        const args = (msg.params?.arguments ?? {}) as Args
        try {
          const out = callMapTool(this.ops, name, args)
          return reply({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }] })
        } catch (err) {
          return reply({ content: [{ type: 'text', text: (err as Error).message }], isError: true })
        }
      }
      default:
        return fail(-32601, `Method not found: ${msg.method}`)
    }
  }
}
