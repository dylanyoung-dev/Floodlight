import { describe, expect, it } from 'vitest'
import type { NodeRole, Surface } from '../../../shared/types'
import { NODE_H, NODE_W, groupLinks, place, plan, type ArchItem } from './arch'

const s = (id: string, type: string, stack: string[] = []): Surface => ({ id, name: id, layer: 'internal', tech: { type, stack } })
const nodes = [s('app', 'Web app', ['Next.js', 'Vercel']), s('api', 'API routes', ['Next.js', 'Vercel']), s('fn1', 'Functions', ['AWS Lambda']), s('fn2', 'Functions', ['AWS Lambda']), s('ddb', 'Database', ['DynamoDB']), s('pg', 'Database', ['Postgres', 'Neon']), s('lib', 'Library')]
const links = [
  { from: 'app', to: 'api', label: 'calls' },
  { from: 'api', to: 'fn1' },
  { from: 'api', to: 'fn2', mocked: true },
  { from: 'fn1', to: 'ddb' },
  { from: 'fn2', to: 'ddb' },
  { from: 'api', to: 'pg' }
]

describe('flow view', () => {
  it('collapses nodes sharing a platform into one, rolling their links up', () => {
    const p = plan(nodes, links, 'platform', new Set())
    expect(p.items.filter((i) => !i.parent).map((i) => i.id).sort()).toEqual(['group:AWS', 'group:Vercel', 'lib', 'pg'])
    expect(p.lines.map((l) => [l.id, l.count])).toEqual([
      ['group:Vercel>group:AWS', 2],
      ['group:Vercel>pg', 1]
    ])
  })

  it('opens a group into a box of its nodes, and puts nodes with no links aside', () => {
    const p = plan(nodes, links, 'platform', new Set(['AWS']))
    expect(p.items.find((i) => i.id === 'box:AWS')?.kind).toBe('box')
    expect(p.items.filter((i) => i.parent === 'box:AWS').map((i) => i.id)).toEqual(['fn1', 'fn2', 'ddb'])
    // lines from outside meet the box, one per outside end, still knowing whose links they carry
    expect(p.lines.find((l) => l.id === 'group:Vercel>box:AWS')).toMatchObject({ count: 2, mocked: false, links: [{ from: 'api', to: 'fn1' }, { from: 'api', to: 'fn2' }] })
    // lines inside it run between its nodes
    expect(p.lines.map((l) => l.id)).toEqual(expect.arrayContaining(['fn1>ddb', 'fn2>ddb']))
    const none = plan([...nodes, s('scripts', 'Library')], links, 'none', new Set())
    expect(none.items.filter((i) => i.parent === 'loose').map((i) => i.id)).toEqual(['lib', 'scripts'])
  })

  it('collapses by type too, keeping a lone node as itself', () => {
    const p = plan(nodes, links, 'type', new Set())
    expect(p.rep.get('fn1')).toBe('group:Functions')
    expect(p.rep.get('app')).toBe('app')
  })
  it('groups a node\'s links to several of one kind into one line to a chip, and opens one back up', () => {
    const p = groupLinks(plan(nodes, links, 'none', new Set()), new Set())
    // api calls two Functions: one line to the chip, and the chip's lines to each, drawn only in focus
    expect(p.items.find((i) => i.id === 'lg:api>Functions')).toMatchObject({ kind: 'links', key: 'Functions' })
    expect(p.lines.find((l) => l.id === 'api>lg:api>Functions')).toMatchObject({ count: 2, mocked: false })
    expect(p.lines.filter((l) => l.fan && l.from === 'lg:api>Functions').map((l) => l.to)).toEqual(['fn1', 'fn2'])
    // into ddb from two Functions: grouped the other way
    expect(p.lines.find((l) => l.id === 'lg:Functions>ddb>ddb')).toMatchObject({ count: 2 })
    // one of a kind stays a plain line
    expect(p.lines.some((l) => l.id === 'api>pg')).toBe(true)
    const opened = groupLinks(plan(nodes, links, 'none', new Set()), new Set(['lg:api>Functions']))
    expect(opened.lines.map((l) => l.id)).toEqual(expect.arrayContaining(['api>fn1', 'api>fn2']))
  })

  it('opens a provider into its deployments: nodes shipped together are a group of their own inside it', () => {
    const dep = new Map([['app', ['Shop']], ['api', ['Shop']]])
    const more = [...nodes, s('docs', 'Website', ['Vercel'])]
    const p = plan(more, links, 'platform', new Set(['Vercel']), (id) => dep.get(id) ?? [])
    expect(p.items.find((i) => i.id === 'group:Vercel/Shop')).toMatchObject({ kind: 'group', key: 'Shop', openKey: 'Vercel/Shop', parent: 'box:Vercel' })
    expect(p.items.find((i) => i.id === 'docs')?.parent).toBe('box:Vercel')
    // a line out of the nested group to outside the box leaves from the box
    expect(p.lines.map((l) => l.id)).toEqual(expect.arrayContaining(['box:Vercel>group:AWS', 'box:Vercel>pg']))
    const opened = plan(more, links, 'platform', new Set(['Vercel', 'Vercel/Shop']), (id) => dep.get(id) ?? [])
    expect(opened.items.find((i) => i.id === 'api')?.parent).toBe('box:Vercel/Shop')
    expect(opened.lines.map((l) => l.id)).toContain('app>api')
  })

  it('collapses by deployment: a node in one goes in it, a node in several stays on its own', () => {
    const in2 = new Map([['app', ['Shop']], ['fn1', ['Shop']], ['fn2', ['Shop', 'Admin']]])
    const p = plan(nodes, links, 'deployment', new Set(), (id) => in2.get(id) ?? [])
    expect(p.rep.get('app')).toBe('group:Shop')
    expect(p.rep.get('fn1')).toBe('group:Shop')
    expect(p.rep.get('fn2')).toBe('fn2')
  })

  it('lays out an entry point that something points at (a test suite, say) instead of failing', async () => {
    const roles = new Map<string, NodeRole>([['app', 'entry'], ['pg', 'end']])
    const more = [...links, { from: 'e2e', to: 'app' }, { from: 'pg', to: 'lib' }]
    const { items } = await place(plan([...nodes, s('e2e', 'Test suite')], more, 'none', new Set()), roles, 'RIGHT')
    expect(items.map((i) => i.id)).toContain('app')
  })

  it('lays it out with ELK: entry points first, lines starting and ending on node edges', async () => {
    const roles = new Map<string, NodeRole>([['pg', 'end']])
    const { items, lines } = await place(plan(nodes, links, 'platform', new Set(['AWS'])), roles, 'RIGHT')
    const abs = (id: string): { x: number; y: number; w: number; h: number } => {
      const i = items.find((x) => x.id === id) as ArchItem
      const p = i.parent ? abs(i.parent) : { x: 0, y: 0 }
      return { x: p.x + i.x, y: p.y + i.y, w: i.w, h: i.h }
    }
    for (const l of lines) {
      expect(l.points.length).toBeGreaterThan(1)
      const end = l.points[l.points.length - 1]
      const to = abs(l.to)
      expect(Math.abs(end.x - to.x), `${l.id} ends on ${l.to}'s left edge`).toBeLessThan(2)
      expect(end.y).toBeGreaterThanOrEqual(to.y - 1)
      expect(end.y).toBeLessThanOrEqual(to.y + to.h + 1)
    }
    // An end goes in the last column: nothing at the top level starts after it.
    for (const i of items.filter((x) => !x.parent)) expect(abs('pg').x).toBeGreaterThanOrEqual(i.x)
    expect(abs('fn1').w).toBe(NODE_W)
    expect(abs('fn1').h).toBe(NODE_H)
  })
})
