import { afterEach, describe, expect, it, vi } from 'vitest'
import { request as httpRequest } from 'http'
import { tmpdir } from 'os'
import { join } from 'path'
import { mkdtempSync, writeFileSync } from 'fs'

vi.mock('./log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }))

const { ConnectPages } = await import('./connectPage')
const { McpServer } = await import('./mcpServer')
const { EXTENSIONS } = await import('../shared/extensions')
const spec = EXTENSIONS.find((e) => e.id === 'sentry')!.connection!

function call(url: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const req = httpRequest({ host: '127.0.0.1', port: u.port, path: u.pathname, method: opts.method ?? 'GET', headers: { ...opts.headers, ...(opts.body ? { 'Content-Length': Buffer.byteLength(opts.body) } : {}) } }, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.on('error', reject)
    req.end(opts.body)
  })
}

let pages: InstanceType<typeof ConnectPages> | undefined
afterEach(() => pages?.stop())

describe("Floodlight's page for a plugin's secret", () => {
  it('takes the secret on its own page, once, from its own origin', async () => {
    const connect = vi.fn(async (_id: string, v: Record<string, string>) => (v.token === 'good-token' ? { connected: true, summary: 'acme · 3 projects' } : { error: 'Sentry refused the token.' }))
    const done = vi.fn()
    pages = new ConnectPages(connect, done)
    const { url, elicitationId } = await pages.request('sentry', 'Sentry', spec)
    expect(url).toBe(`${pages.origin}/connect/${elicitationId}`)

    const form = await call(url)
    expect(form.status).toBe(200)
    expect(form.body).toContain('name="token" type="password"')
    expect(form.body).toContain('Claude never sees it')

    const post = (origin: string, token: string): ReturnType<typeof call> =>
      call(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ org: 'acme', url: '', token }).toString() })
    expect((await post('http://evil.example', 'good-token')).status).toBe(403) // another site can't post to it
    expect(connect).not.toHaveBeenCalled()
    const wrong = await post(pages.origin, 'wrong-token-123')
    expect(wrong.status).toBe(400)
    expect(wrong.body).toContain('Sentry refused the token.')
    expect(wrong.body).toContain('value="acme"') // what isn't secret is kept; the token isn't
    expect(wrong.body).not.toContain('wrong-token-123')
    const ok = await post(pages.origin, 'good-token')
    expect(ok.status).toBe(200)
    expect(ok.body).toContain('acme · 3 projects')
    expect(done).toHaveBeenCalledWith('sentry')
    expect((await call(url)).status).toBe(404) // used once
  })
  it('refuses another host name, and links it never made', async () => {
    pages = new ConnectPages(async () => ({ connected: true }))
    const { url } = await pages.request('sentry', 'Sentry', spec)
    expect((await call(url, { headers: { Host: 'attacker.example' } })).status).toBe(421)
    expect((await call(`${pages.origin}/connect/${'x'.repeat(32)}`)).status).toBe(404)
  })
})

describe('connect_service over MCP', () => {
  async function setup(connected: boolean) {
    const dir = mkdtempSync(join(tmpdir(), 'fl-mcp-'))
    const opened: string[] = []
    pages = new ConnectPages(async () => ({ connected: true }))
    const p = pages
    const server = new McpServer(
      { version: 't', project: () => ({ id: 'p', name: 'P', repos: [], sections: [] }), snapshot: () => null, layout: () => ({ groups: [], members: {} }), connected: () => connected, connectLink: (e: { connection: string; service: string }) => p.request(e.connection, e.service, spec), openConfigure: (x: string) => (opened.push(x), true) } as never,
      join(dir, 'mcp.json')
    )
    await server.start()
    const info = JSON.parse((await import('fs')).readFileSync(join(dir, 'mcp.json'), 'utf8'))
    const send = async (elicitation?: string) => {
      const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'connect_service', arguments: { plugin: 'sentry' } } })
      const r = await call(`http://127.0.0.1:${info.port}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${info.token}`, 'Content-Type': 'application/json', ...(elicitation ? { 'X-Floodlight-Elicitation': elicitation } : {}) }, body })
      return JSON.parse(r.body)
    }
    return { server, send, opened, dir }
  }
  it('asks the client to open the page when it can (URL mode), never carrying the secret', async () => {
    const { server, send, opened } = await setup(false)
    const r = await send('form,url')
    expect(r.error.code).toBe(-32042)
    const [el] = r.error.data.elicitations
    expect(el.mode).toBe('url')
    expect(el.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/connect\//)
    expect(el.url).toContain(el.elicitationId)
    expect(opened).toEqual([])
    server.stop()
  })
  it('opens Configure in the window when the client has no URL mode, and says connected once it is', async () => {
    const a = await setup(false)
    const r = await a.send('form')
    expect(r.result.isError).toBe(true)
    expect(r.result.content[0].text).toMatch(/set it in Floodlight: workspace configuration → Extensions → Sentry → Configure \(Floodlight has opened it/)
    expect(r.result.content[0].text).toMatch(/Never ask them for the token/)
    expect(a.opened).toEqual(['sentry'])
    a.server.stop()
    const b = await setup(true)
    expect(JSON.parse((await b.send('url')).result.content[0].text)).toEqual({ plugin: 'sentry', connected: true })
    b.server.stop()
  })
})
