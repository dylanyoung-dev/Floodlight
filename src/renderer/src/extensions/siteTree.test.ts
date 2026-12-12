import { describe, expect, it } from 'vitest'
import type { Page } from '../../../shared/extensions'
import { siteTree, visibleTree } from './siteTree'

const page = (route: string, kind: 'page' | 'api' = 'page'): Page => ({ route, kind, by: 'nextjs', how: '' }) as Page

describe('the site map', () => {
  const pages = ['/', '/pricing', '/dashboard/composer', '/dashboard/composer/:id', '/dashboard/composer/:id/edit', '/dashboard/billing'].map((r) => page(r))
  const apis = ['/api/admin/users', '/api/admin/teams'].map((r) => page(r, 'api'))
  it('builds a tree from the paths, folding a folder with one thing in it', () => {
    const t = siteTree([...pages, ...apis])
    expect(t.page?.route).toBe('/')
    expect(t.children.map((c) => c.label)).toEqual(['pricing', 'dashboard', 'api/admin'])
    expect(t.children[1].page).toBeUndefined() // a folder
    expect(t.children[1].children.map((c) => c.label)).toEqual(['billing', 'composer'])
    expect(t.total).toBe(7)
  })
  it('shows three levels, and what is below a node once it is opened', () => {
    const t = siteTree(pages)
    const shut = visibleTree(t, 3, new Set())
    expect(shut.nodes.map((n) => n.path)).toEqual(['/', '/pricing', '/dashboard', '/dashboard/billing', '/dashboard/composer'])
    expect(shut.hidden.get('/dashboard/composer')).toBe(2)
    const open = visibleTree(t, 3, new Set(['/dashboard/composer']))
    expect(open.nodes.map((n) => n.path)).toContain('/dashboard/composer/:id')
    expect(open.hidden.get('/dashboard/composer/:id')).toBe(1)
  })
})

describe('laying out the site map', () => {
  it("puts a node's plain pages in a grid under it, and its branches beside the grid", async () => {
    const { layoutSite } = await import('./siteTree')
    const t = siteTree(['/', '/a', '/b', '/c', '/d', '/e', '/shop/x', '/shop/y'].map((r) => page(r)))
    const shown = visibleTree(t, 3, new Set())
    const l = layoutSite(t, new Set(shown.nodes.map((n) => n.path)), () => ({ w: 100, h: 50 }))
    expect(l.frames.map((f) => [f.path, f.count])).toEqual([['/', 5], ['/shop', 2]])
    expect(l.links).toContainEqual({ from: '/', to: 'frame:/' })
    expect(l.links).toContainEqual({ from: '/', to: '/shop' })
    // nothing overlaps
    const boxes = [...l.at].map(([, p]) => p)
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(Math.abs(boxes[i].x - boxes[j].x) >= 100 || Math.abs(boxes[i].y - boxes[j].y) >= 50).toBe(true)
  })
})
