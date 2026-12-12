import type { Page } from '../../../shared/extensions'

// A web app's routes as a tree, by their path: the homepage on top, each segment a level below. A path
// with no page of its own (/dashboard, when only its subpages are routes) is a folder; a folder with a
// single thing in it is drawn as one ("api/admin").
export interface SiteNode {
  path: string // "/dashboard/composer"
  label: string // its own segment(s): "composer", or "api/admin" when folded
  depth: number
  page?: Page
  api?: Page
  children: SiteNode[]
  total: number // routes below it, at any depth
}

export function siteTree(pages: Page[], rootLabel = '/'): SiteNode {
  const root: SiteNode = { path: '/', label: rootLabel, depth: 0, children: [], total: 0 }
  const byPath = new Map<string, SiteNode>([['/', root]])
  for (const p of pages) {
    const segs = p.route.split('/').filter(Boolean)
    let at = root
    segs.forEach((seg, i) => {
      const path = '/' + segs.slice(0, i + 1).join('/')
      let n = byPath.get(path)
      if (!n) {
        n = { path, label: seg, depth: i + 1, children: [], total: 0 }
        byPath.set(path, n)
        at.children.push(n)
      }
      at = n
    })
    if (p.kind === 'api') at.api ??= p
    else at.page ??= p
  }
  // fold folders with one thing in them into it (not the homepage)
  const fold = (n: SiteNode): void => {
    n.children = n.children.map((c) => {
      while (!c.page && !c.api && c.children.length === 1) {
        const only = c.children[0]
        c = { ...only, label: `${c.label}/${only.label}`, depth: c.depth }
      }
      return c
    })
    for (const c of n.children) {
      const shift = (x: SiteNode, d: number): void => {
        x.depth = d
        x.children.forEach((k) => shift(k, d + 1))
      }
      shift(c, n.depth + 1)
      fold(c)
    }
  }
  fold(root)
  // pages first, then folders of pages, then API routes, each by name
  const hasPage = (n: SiteNode): boolean => !!n.page || n.children.some(hasPage)
  const rank = (n: SiteNode): number => (n.page ? 0 : hasPage(n) ? 1 : 2) // pages, folders of pages, API routes
  const order = (n: SiteNode): void => {
    n.children.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label))
    n.children.forEach(order)
    n.total = n.children.reduce((a, c) => a + c.total + (c.page || c.api ? 1 : 0) + (c.page && c.api ? 1 : 0), 0)
  }
  order(root)
  return root
}

// What's drawn: everything down to `levels` deep (the homepage is level 1), and below a node only once
// it's opened.
export function visibleTree(root: SiteNode, levels: number, opened: Set<string>): { nodes: SiteNode[]; links: { from: string; to: string }[]; hidden: Map<string, number> } {
  const nodes: SiteNode[] = []
  const links: { from: string; to: string }[] = []
  const hidden = new Map<string, number>() // by path: routes folded away below it
  const walk = (n: SiteNode): void => {
    nodes.push(n)
    if (!n.children.length) return
    if (n.depth + 1 >= levels && !opened.has(n.path)) {
      hidden.set(n.path, n.total)
      return
    }
    for (const c of n.children) {
      links.push({ from: n.path, to: c.path })
      walk(c)
    }
  }
  walk(root)
  return { nodes, links, hidden }
}

// Where everything goes. A node's children that have none showing are pages to look through: they sit in a
// framed grid under it, one line to the frame. Children with their own showing are branches, side by side
// next to that grid, a line to each. So a wide level wraps instead of running off in one long row.
export interface SiteLayout {
  at: Map<string, { x: number; y: number }>
  frames: { path: string; x: number; y: number; w: number; h: number; count: number }[]
  links: { from: string; to: string }[] // to a node's path, or "frame:<path>"
}
export function layoutSite(root: SiteNode, shown: Set<string>, size: (n: SiteNode) => { w: number; h: number }): SiteLayout {
  const GAP = 24
  const DOWN = 56 // from a node to what's under it
  const PAD = 16
  const HEAD = 26 // the frame's label
  const kidsOf = (n: SiteNode): SiteNode[] => n.children.filter((c) => shown.has(c.path))
  interface Box {
    w: number
    h: number
    leaves: SiteNode[]
    branches: SiteNode[]
    grid?: { cols: number; w: number; h: number; cellW: number; rowH: number[] }
  }
  const boxes = new Map<string, Box>()
  const measure = (n: SiteNode): Box => {
    const own = size(n)
    const kids = kidsOf(n)
    const leaves = kids.filter((k) => !kidsOf(k).length)
    const branches = kids.filter((k) => kidsOf(k).length)
    let w = 0
    let h = 0
    let grid: Box['grid']
    if (leaves.length) {
      const cols = leaves.length <= 3 ? leaves.length : Math.min(5, Math.ceil(Math.sqrt(leaves.length)))
      const cellW = Math.max(...leaves.map((l) => size(l).w))
      const rowH: number[] = []
      leaves.forEach((l, i) => (rowH[Math.floor(i / cols)] = Math.max(rowH[Math.floor(i / cols)] ?? 0, size(l).h)))
      const gw = cols * cellW + (cols - 1) * GAP + 2 * PAD
      const gh = rowH.reduce((a, b) => a + b, 0) + (rowH.length - 1) * GAP + 2 * PAD + HEAD
      grid = { cols, w: gw, h: gh, cellW, rowH }
      w = gw
      h = gh
    }
    for (const b of branches) {
      const bb = measure(b)
      w += (w ? GAP * 2 : 0) + bb.w
      h = Math.max(h, bb.h)
    }
    const box = { w: Math.max(own.w, w), h: own.h + (kids.length ? DOWN + h : 0), leaves, branches, grid }
    boxes.set(n.path, box)
    return box
  }
  const out: SiteLayout = { at: new Map(), frames: [], links: [] }
  const place = (n: SiteNode, x: number, y: number): void => {
    const box = boxes.get(n.path) ?? measure(n)
    const own = size(n)
    out.at.set(n.path, { x: x + (box.w - own.w) / 2, y })
    const under = y + own.h + DOWN
    const rowW = (box.grid?.w ?? 0) + box.branches.reduce((a, b) => a + (a || box.grid ? GAP * 2 : 0) + boxes.get(b.path)!.w, 0)
    let cx = x + (box.w - rowW) / 2
    if (box.grid) {
      const g = box.grid
      out.frames.push({ path: n.path, x: cx, y: under, w: g.w, h: g.h, count: box.leaves.length })
      out.links.push({ from: n.path, to: `frame:${n.path}` })
      let ry = under + PAD + HEAD
      g.rowH.forEach((rh, r) => {
        box.leaves.slice(r * g.cols, (r + 1) * g.cols).forEach((l, c) => place(l, cx + PAD + c * (g.cellW + GAP), ry))
        ry += rh + GAP
      })
      cx += g.w + GAP * 2
    }
    for (const b of box.branches) {
      out.links.push({ from: n.path, to: b.path })
      place(b, cx, under)
      cx += boxes.get(b.path)!.w + GAP * 2
    }
  }
  measure(root)
  place(root, 0, 0)
  return out
}
