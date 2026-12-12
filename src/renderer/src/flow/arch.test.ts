import { describe, expect, it } from 'vitest'
import type { NodeRole, Surface } from '../../../shared/types'
import { NODE_H, NODE_W, place, plan, type ArchItem } from './arch'

const s = (id: string, type: string, stack: string[] = []): Surface => ({ id, name: id, layer: 'internal', tests: {}, tech: { type, stack } })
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
    expect(p.lines.find((l) => l.id === 'group:Vercel>fn2')).toMatchObject({ mocked: true, count: 1 })
    const none = plan([...nodes, s('scripts', 'Library')], links, 'none', new Set())
    expect(none.items.filter((i) => i.parent === 'loose').map((i) => i.id)).toEqual(['lib', 'scripts'])
  })

  it('collapses by type too, keeping a lone node as itself', () => {
    const p = plan(nodes, links, 'type', new Set())
    expect(p.rep.get('fn1')).toBe('group:Functions')
    expect(p.rep.get('app')).toBe('app')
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
