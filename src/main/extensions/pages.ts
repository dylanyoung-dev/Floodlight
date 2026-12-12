import { extensionMeta, type ExtensionMeta, type Page, type PageFramework, type PagesData, type PagesNode } from '../../shared/extensions'
import type { RouteRule } from '../../shared/types'
import type { ExtensionResult, ReadContext } from './types'

// Pages: a web app's pages and API routes, read from its code, for its inner view (and Screenshots).
// Each framework plugin finds its own: Next.js from its folders, ASP.NET Core from Razor Pages, Blazor
// components and MVC controllers, and Sitemap from sitemap.xml for any web app. Playwright specs that
// visit a page are noted on it. Each page goes to the node whose folder holds its file.

export interface PagePlugin {
  meta: ExtensionMeta
  // The pages in these files (every file the read has, repo-relative), with the file each one is in.
  find(files: string[], read: (path: string) => string): Page[]
}

const posixDir = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const clean = (route: string): string => ('/' + route.split('/').filter(Boolean).join('/')).replace(/\/+$/, '') || '/'

// ---- Next.js ----

// One folder name in app/: what it adds to the URL. Route groups "(x)" and parallel slots "@x" add
// nothing; private folders "_x" and intercepting ones "(.)x" aren't routes.
function nextSegment(seg: string): { part?: string; group?: string; skip?: boolean } {
  if (seg.startsWith('_') || /^\(\.+\)/.test(seg)) return { skip: true }
  if (/^\(.+\)$/.test(seg)) return { group: seg }
  if (seg.startsWith('@')) return {}
  const optional = seg.match(/^\[\[\.\.\.(\w+)\]\]$/)
  if (optional) return { part: '*' }
  const catchAll = seg.match(/^\[\.\.\.(\w+)\]$/)
  if (catchAll) return { part: '*' }
  const dyn = seg.match(/^\[(\w+)\]$/)
  if (dyn) return { part: `:${dyn[1]}` }
  return { part: seg }
}

// The values generateStaticParams returns, when they're written out: [{ slug: 'hello' }, …].
function staticExample(route: string, source: string): string | undefined {
  const body = source.match(/generateStaticParams[\s\S]{0,600}?return\s*\[([\s\S]{0,400}?)\]/)?.[1]
  const first = body?.match(/\{([^}]*)\}/)?.[1]
  if (!first) return
  const values = Object.fromEntries([...first.matchAll(/(\w+)\s*:\s*['"`]([^'"`]+)['"`]/g)].map((m) => [m[1], m[2]]))
  const out = route.replace(/:(\w+)/g, (_, k: string) => values[k] ?? `:${k}`)
  return out.includes(':') || out.includes('*') ? undefined : out
}

// Which paths the middleware guards: export const config = { matcher: ['/dashboard/:path*'] }.
function middlewareMatchers(source: string): string[] {
  const m = source.match(/matcher\s*:\s*(\[[\s\S]*?\]|['"`][^'"`]+['"`])/)?.[1]
  return m ? [...m.matchAll(/['"`]([^'"`]+)['"`]/g)].map((x) => x[1]) : []
}
const guards = (matchers: string[], route: string): boolean =>
  matchers.some((m) => {
    const base = m.replace(/\/:path\*.*$|\/\(.*$|\*.*$/, '').replace(/\/$/, '')
    return !!base && !base.startsWith('/((?!') && (route === base || route.startsWith(base + '/'))
  })

export const nextjsPlugin: PagePlugin = {
  meta: extensionMeta('nextjs'),
  find(files, read) {
    // A Next.js app: a package.json that depends on next. Its folder is the app's root.
    const roots = files.filter((f) => /(^|\/)package\.json$/.test(f) && /"next"\s*:/.test(read(f))).map(posixDir)
    if (!roots.length) return []
    const rootOf = (f: string): string | undefined => roots.filter((r) => !r || f.startsWith(r + '/')).sort((a, b) => b.length - a.length)[0]
    const middleware = new Map(roots.map((r) => [r, middlewareMatchers(read([r, 'middleware.ts'].filter(Boolean).join('/')) || read([r, 'src/middleware.ts'].filter(Boolean).join('/')))]))
    const out: Page[] = []
    for (const f of files) {
      const root = rootOf(f)
      if (root === undefined) continue
      const rel = root ? f.slice(root.length + 1) : f
      const app = rel.match(/^(?:src\/)?app\/(?:(.*)\/)?(page|route)\.(?:tsx|jsx|ts|js|mdx)$/)
      if (app) {
        const segs = (app[1] ?? '').split('/').filter(Boolean).map(nextSegment)
        if (segs.some((s) => s.skip)) continue
        const route = clean(segs.map((s) => s.part ?? '').join('/'))
        const group = segs.find((s) => s.group)?.group
        const isApi = app[2] === 'route'
        const src = read(f)
        const methods = isApi ? [...src.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)].map((m) => m[1]) : undefined
        const example = !isApi && /[:*]/.test(route) ? staticExample(route, src) : undefined
        out.push({ route, kind: isApi ? 'api' : 'page', file: f, by: 'nextjs', how: isApi ? 'route handler' : 'app router', ...(group ? { section: group } : {}), ...(methods?.length ? { methods } : {}), ...(example ? { example } : {}), ...(guards(middleware.get(root) ?? [], route) ? { protected: true } : {}) })
        continue
      }
      const pages = rel.match(/^(?:src\/)?pages\/(.*)\.(?:tsx|jsx|ts|js|mdx)$/)
      if (pages) {
        const name = pages[1]
        if (/(^|\/)_(app|document|error)$/.test(name) || /\.(test|spec)$/.test(name)) continue
        const isApi = name === 'api' || name.startsWith('api/')
        const route = clean(name.split('/').map((s) => (s === 'index' ? '' : (nextSegment(s).part ?? s))).join('/'))
        out.push({ route, kind: isApi ? 'api' : 'page', file: f, by: 'nextjs', how: isApi ? 'API route' : 'pages router', ...(guards(middleware.get(root) ?? [], route) ? { protected: true } : {}) })
      }
    }
    return out
  }
}

// ---- ASP.NET Core ----

// A route template's parameters as :name: "{id:int}" → ":id", "{*slug}" → "*", "{page?}" → ":page".
const aspRoute = (t: string): string => t.replace(/\{\*{1,2}[^}]+\}/g, '*').replace(/\{(\w+)[^}]*\}/g, ':$1')

export const aspnetPlugin: PagePlugin = {
  meta: extensionMeta('aspnet'),
  find(files, read) {
    const out: Page[] = []
    for (const f of files) {
      // Razor Pages: Pages/**/X.cshtml starting with @page, its route from its path ("Index" is the folder).
      const razor = f.match(/^(?:(.*?)\/)?(?:Areas\/(\w+)\/)?Pages\/(.*)\.cshtml$/)
      if (razor) {
        const name = razor[3]
        if (name.split('/').some((s) => s.startsWith('_'))) continue // layouts, partials, _ViewStart
        const src = read(f)
        const directive = src.match(/^\s*@page(?:[ \t]+("[^"\n]*"))?/m)
        if (!directive) continue
        const template = directive[1] ? JSON.parse(directive[1]) as string : ''
        const base = (razor[2] ? `${razor[2]}/` : '') + name.split('/').filter((s, i, all) => !(i === all.length - 1 && s === 'Index')).join('/')
        const route = clean(template.startsWith('/') ? aspRoute(template) : `${base}/${aspRoute(template)}`)
        out.push({ route, kind: 'page', file: f, by: 'aspnet', how: 'Razor Page', ...(razor[2] ? { section: razor[2] } : {}), ...(/\[Authorize\b/.test(src) || /@attribute\s*\[Authorize/.test(src) ? { protected: true } : {}) })
        continue
      }
      // Blazor: every @page "/route" in a .razor component.
      if (f.endsWith('.razor')) {
        const src = read(f)
        for (const m of src.matchAll(/^\s*@page\s+"([^"]+)"/gm))
          out.push({ route: clean(aspRoute(m[1])), kind: 'page', file: f, by: 'aspnet', how: 'Blazor', ...(/@attribute\s*\[Authorize/.test(src) ? { protected: true } : {}) })
        continue
      }
      // MVC and Web API controllers.
      if (/Controller\.cs$/.test(f)) out.push(...controllerRoutes(f, read(f)))
    }
    return out
  }
}

// A controller's actions: attribute routes ([Route], [HttpGet("…")]) with [controller]/[action] filled in,
// else the default {controller}/{action}/{id?}. [ApiController] ones are API routes; the rest are pages
// when they're GETs.
function controllerRoutes(file: string, src: string): Page[] {
  const cls = src.match(/class\s+(\w+?)Controller\b/)
  if (!cls) return []
  const controller = cls[1]
  const head = src.slice(0, cls.index)
  const classAttrs = head.slice(head.lastIndexOf(';') + 1)
  const api = /\[ApiController\b/.test(classAttrs) || /:\s*ControllerBase\b/.test(src.slice(cls.index!, cls.index! + 200))
  const classRoute = [...classAttrs.matchAll(/\[Route\(\s*"([^"]*)"/g)].pop()?.[1]
  const authorizedClass = /\[Authorize\b/.test(classAttrs)
  const out: Page[] = []
  const body = src.slice(cls.index!)
  // Each public method, with the attributes just above it.
  const METHOD = /((?:\s*\[[^\]]*\]\s*)*)\s*public\s+(?:async\s+)?(?:virtual\s+)?[\w<>[\],\s.?]+?\s+(\w+)\s*\(/g
  for (const m of body.matchAll(METHOD)) {
    const attrs = m[1] ?? ''
    const action = m[2]
    if (action === controller + 'Controller' || /\[NonAction\]/.test(attrs)) continue
    const verbs = [...attrs.matchAll(/\[Http(Get|Post|Put|Delete|Patch|Head|Options)(?:\(\s*("[^"]*"))?/g)]
    const routeAttr = attrs.match(/\[Route\(\s*("[^"]*")/)?.[1]
    const methods = verbs.length ? verbs.map((v) => v[1].toUpperCase()) : ['GET']
    const quoted = routeAttr ?? verbs.find((v) => v[2])?.[2]
    const template = quoted ? (JSON.parse(quoted) as string) : undefined
    const fill = (t: string): string => t.replace(/\[controller\]/gi, controller).replace(/\[action\]/gi, action)
    let route: string
    if (template?.startsWith('/') || template?.startsWith('~/')) route = fill(template.replace(/^~/, ''))
    else if (classRoute !== undefined || template !== undefined) route = [classRoute, template].filter((x) => x !== undefined).map((x) => fill(x!)).join('/')
    else if (api) continue // an API controller with no routes says nothing about its URLs
    else route = controller === 'Home' && action === 'Index' ? '' : action === 'Index' ? controller : `${controller}/${action}`
    const kind = api ? 'api' : methods.includes('GET') ? 'page' : 'api'
    out.push({ route: clean(aspRoute(route)), kind, file, by: 'aspnet', how: `${api ? 'API' : 'MVC'}: ${controller}Controller.${action}`, ...(kind === 'api' ? { methods } : {}), ...(authorizedClass || /\[Authorize\b/.test(attrs) ? { protected: true } : {}) })
  }
  return out
}

// ---- any web app: sitemap.xml ----

export const sitemapPlugin: PagePlugin = {
  meta: extensionMeta('sitemap'),
  find(files, read) {
    const out: Page[] = []
    for (const f of files.filter((x) => /(^|\/)sitemap\.xml$/.test(x)))
      for (const m of read(f).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
        let path: string
        try {
          path = new URL(m[1]).pathname
        } catch {
          path = m[1]
        }
        out.push({ route: clean(decodeURIComponent(path)), kind: 'page', file: f, by: 'sitemap', how: 'sitemap.xml' })
      }
    return out
  }
}

export const PAGE_PLUGINS: PagePlugin[] = [nextjsPlugin, aspnetPlugin, sitemapPlugin]

// The URL paths a Playwright spec opens: page.goto('/orders') or goto(`${base}/orders`).
export function visitedPaths(source: string): string[] {
  const out = new Set<string>()
  for (const m of source.matchAll(/\.goto\(\s*(['"`])([^'"`]*)\1/g)) {
    const raw = m[2].replace(/^\$\{[^}]+\}/, '')
    let path = raw
    if (/^https?:\/\//.test(raw)) {
      try {
        path = new URL(raw).pathname
      } catch {
        continue
      }
    }
    if (path.startsWith('/')) out.add(path.split(/[?#]/)[0].replace(/\/+$/, '') || '/')
  }
  return [...out]
}

// Whether a concrete path is this route: "/orders/1001" is "/orders/:id".
export function matchesRoute(route: string, path: string): boolean {
  const r = route.split('/').filter(Boolean)
  const p = path.split('/').filter(Boolean)
  for (let i = 0; i < r.length; i++) {
    if (r[i] === '*') return true
    if (i >= p.length) return false
    if (!r[i].startsWith(':') && r[i].toLowerCase() !== p[i].toLowerCase()) return false
  }
  return r.length === p.length
}

// ---- Claude's route rules (any framework) ----

// A glob as a regular expression: ** any folders, * within one, ? one character, {a,b} either.
export function globRe(glob: string): RegExp {
  let re = ''
  const g = glob.replace(/\\/g, '/').replace(/^\.?\//, '')
  for (let i = 0; i < g.length; i++) {
    const c = g[i]
    if (c === '*' && g[i + 1] === '*') {
      i++
      if (g[i + 1] === '/') (i++, (re += '(?:.*/)?'))
      else re += '.*'
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else if (c === '{') {
      const end = g.indexOf('}', i)
      if (end < 0) re += '\\{'
      else (re += `(?:${g.slice(i + 1, end).split(',').map((x) => x.replace(/[.+^$()|[\]\\]/g, '\\$&')).join('|')})`), (i = end)
    } else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`, 'i')
}

// A file's route by a rule: its path under root without the extension; index/page/route files are their
// folder; [id], [[id]] and $id are :id (anywhere in a name: @[user] is @:user); [...x] is *; (group) folders
// add nothing.
export function routeByRule(file: string, rule: RouteRule): string | null {
  const root = rule.root.replace(/\\/g, '/').replace(/^\.?\/+|\/+$/g, '')
  if (root && !file.startsWith(root + '/')) return null
  const segs = (root ? file.slice(root.length + 1) : file).replace(/\.[^./]+$/, '').split('/')
  if (/^(index|page|route|\+page|\+server|_index)(@.*)?$/i.test(segs[segs.length - 1])) segs.pop()
  const out = segs
    .filter((s) => s && !/^\(.*\)$/.test(s))
    .map((s) => s.replace(/\[\[?\.\.\.[^\]]+\]\]?/g, '*').replace(/\[\[([^\]]+)\]\]/g, ':$1').replace(/\[([^\]]+)\]/g, ':$1').replace(/^\$(.+)$/, ':$1'))
  const prefix = (rule.prefix ?? '').replace(/\/+$/, '')
  return (prefix + '/' + out.join('/')).replace(/\/+/g, '/').replace(/(.)\/$/, '$1') || '/'
}

// The pages Claude's rules find, on the node each rule is on.
function rulePages(ctx: ReadContext, all: string[]): { node: string; page: Page }[] {
  const out: { node: string; page: Page }[] = []
  for (const c of ctx.sections)
    for (const rule of c.routes ?? []) {
      const re = globRe(rule.files)
      for (const f of all) {
        if (!re.test(f)) continue
        const route = routeByRule(f, rule)
        if (route) out.push({ node: c.id, page: { route, kind: rule.kind ?? 'page', file: f, by: 'rules', how: "Claude's route rule" } })
      }
    }
  return out
}

export function runPages(ctx: ReadContext, plugins: PagePlugin[]): ExtensionResult<PagesNode, PagesData> {
  const files = [...ctx.source.others, ...ctx.source.files]
  const found: { node?: string; page: Page }[] = [...rulePages(ctx, ctx.source.paths ?? files), ...plugins.flatMap((p) => p.find(files, ctx.read)).map((page) => ({ page }))]
  const nodes: Record<string, PagesNode> = {}
  for (const { node, page } of found) {
    const owner = node ?? (page.file ? ctx.ownerOf(page.file) : undefined)
    if (!owner) continue
    const n = (nodes[owner] ??= { frameworks: [], pages: [] })
    // The same route from two sources (a sitemap and the code): the code's wins, the other adds nothing.
    const had = n.pages.find((x) => x.route === page.route && x.kind === page.kind)
    if (had) continue
    n.pages.push(page)
    if (!n.frameworks.includes(page.by)) n.frameworks.push(page.by)
  }
  // The Playwright specs that open each page, and a real path for a dynamic one when a spec has it.
  for (const spec of ctx.source.files) {
    const src = ctx.read(spec)
    if (!/\.goto\(/.test(src)) continue
    for (const path of visitedPaths(src))
      for (const n of Object.values(nodes))
        for (const p of n.pages.filter((x) => x.kind === 'page' && matchesRoute(x.route, path))) {
          p.specs = [...new Set([...(p.specs ?? []), spec])]
          if (!p.example && /[:*]/.test(p.route) && path !== p.route) p.example = path
        }
  }
  const order = (a: Page, b: Page): number => (a.kind === b.kind ? a.route.localeCompare(b.route) : a.kind === 'page' ? -1 : 1)
  for (const n of Object.values(nodes)) n.pages.sort(order)
  const all = Object.values(nodes).flatMap((n) => n.pages)
  return { nodes, data: { pages: all.filter((p) => p.kind === 'page').length, apis: all.filter((p) => p.kind === 'api').length } }
}
