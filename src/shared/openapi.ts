import { load } from 'js-yaml'

// An API link's routes, written like an OpenAPI spec: its `paths` (a whole document, or just the paths).
//
//   paths:
//     /v1/track:
//       post:
//         summary: Record an event
export interface Route {
  method: string // GET, POST…
  path: string
  summary?: string
  params?: string[] // parameter names, in their order
  body?: boolean // takes a request body
  responses?: string[] // the status codes it answers with
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

export const SPEC_EXAMPLE = `paths:
  /v1/track:
    post:
      summary: Record an event
  /v1/page:
    post:
      summary: Record a page view`

export function parseRoutes(spec: string | undefined): { routes: Route[]; error?: string } {
  if (!spec?.trim()) return { routes: [] }
  let doc: unknown
  try {
    doc = load(spec)
  } catch (e) {
    return { routes: [], error: (e as Error).message.split('\n')[0] }
  }
  if (!isObj(doc)) return { routes: [], error: 'Expected paths: with a route under it, like the example.' }
  const paths = isObj(doc.paths) ? doc.paths : Object.keys(doc).some((k) => k.startsWith('/')) ? doc : null
  if (!paths) return { routes: [], error: 'No paths: found. Each route is a path (starting with /) with its methods under it.' }
  const routes: Route[] = []
  for (const [path, ops] of Object.entries(paths)) {
    if (!path.startsWith('/')) return { routes, error: `"${path}" isn't a path: paths start with /.` }
    if (!isObj(ops)) {
      routes.push({ method: '—', path })
      continue
    }
    const shared = Array.isArray(ops.parameters) ? ops.parameters : []
    const methods = Object.keys(ops).filter((m) => METHODS.includes(m.toLowerCase()))
    if (!methods.length) routes.push({ method: '—', path })
    for (const m of methods) {
      const op = isObj(ops[m]) ? (ops[m] as Obj) : {}
      const params = [...shared, ...(Array.isArray(op.parameters) ? op.parameters : [])].flatMap((p) => (isObj(p) && typeof p.name === 'string' ? [p.name] : []))
      const responses = isObj(op.responses) ? Object.keys(op.responses) : []
      routes.push({
        method: m.toUpperCase(),
        path,
        ...(typeof op.summary === 'string' ? { summary: op.summary } : typeof op.description === 'string' ? { summary: op.description.split('\n')[0] } : {}),
        ...(params.length ? { params } : {}),
        ...(op.requestBody ? { body: true } : {}),
        ...(responses.length ? { responses } : {})
      })
    }
  }
  return { routes }
}
