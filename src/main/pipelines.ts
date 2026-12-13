import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'js-yaml'
import type { Pipeline, PipelineJob, PipelineNote, ProjectConfig, SectionConfig } from '../shared/types'

// The project's CI/CD: its GitHub Actions workflows, each matched to the nodes it touches.

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? [v] : [])
const clean = (p: string): string => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')

// Where it ships to, from a job's run lines and actions.
const TARGETS: [string, RegExp][] = [
  ['Terraform', /terraform\s+apply|hashicorp\/setup-terraform[\s\S]*terraform\s+apply/i],
  ['Cloudflare', /wrangler|cloudflare\/wrangler-action|cloudflare\/pages-action/i],
  ['Vercel preview', /vercel-preview|vercel\s+deploy(?![^\n]*--prod)/i],
  ['Vercel', /vercel\s+(deploy\s[^\n]*)?--prod|amondnet\/vercel-action/i],
  ['npm', /\b(npm|pnpm|yarn)\s+publish\b|changeset\s+publish/i],
  ['AWS', /aws\s+s3\s+(sync|cp)|sam\s+deploy|cdk\s+deploy|aws\s+lambda\s+update|aws-actions\/amazon-ecs-deploy/i],
  ['Neon preview', /neondatabase\/(create|delete|reset)-branch-action|neonctl\s+branches|neon-preview-branch/i]
]
const deploysOf = (text: string): string[] => TARGETS.filter(([, re]) => re.test(text)).map(([t]) => t)

// A glob's fixed start: 'apps/edge/**' → 'apps/edge', '**' → '', 'apps/x/migrate.js' → itself.
export function globBase(pattern: string): string {
  const at = pattern.search(/[*?[{]/)
  if (at < 0) return clean(pattern)
  const head = pattern.slice(0, at)
  return clean(head.slice(0, head.lastIndexOf('/') + 1))
}

// Does a folder or file the workflow watches (or works in) touch a node's folder? Either one inside the
// other: 'infrastructure/lambda-functions' touches every Lambda under it, and a file in a node is that node.
export const touchesPath = (base: string, node: string): boolean => base === '' || node === base || node.startsWith(base + '/') || base.startsWith(node + '/')

function triggersOf(on: unknown): { triggers: string[]; paths: string[]; openEnded: boolean; kinds: Set<string> } {
  const events: Obj = typeof on === 'string' ? { [on]: null } : Array.isArray(on) ? Object.fromEntries(on.map((e) => [String(e), null])) : isObj(on) ? on : {}
  const triggers: string[] = []
  const paths: string[] = []
  const kinds = new Set<string>()
  let openEnded = false // a PR or push trigger with no paths filter runs on any change
  for (const [ev, v] of Object.entries(events)) {
    const o = isObj(v) ? v : {}
    const branches = list(o.branches)
    if (ev === 'pull_request' || ev === 'pull_request_target' || ev === 'push') {
      kinds.add(ev === 'push' ? 'push' : 'pr')
      const tags = list(o.tags)
      triggers.push(`${ev === 'push' ? 'Push' : 'Pull request'}${branches.length ? ` → ${branches.join(', ')}` : tags.length ? ` → tags ${tags.join(', ')}` : ''}`)
      const ps = list(o.paths)
      if (ps.length) paths.push(...ps)
      else openEnded = true
    } else if (ev === 'workflow_dispatch') (kinds.add('manual'), triggers.push('Manual'))
    else if (ev === 'schedule') (kinds.add('manual'), triggers.push('Schedule'))
    else if (ev === 'workflow_run') (kinds.add('manual'), triggers.push(`After ${list(isObj(v) ? v.workflows : undefined).join(', ') || 'another workflow'}`))
    else if (ev === 'release') (kinds.add('push'), triggers.push('Release published'))
    else (kinds.add('manual'), triggers.push(ev.replace(/_/g, ' ')))
  }
  return { triggers, paths: [...new Set(paths)], openEnded, kinds }
}

// One workflow file, summarised and matched to the nodes (sections with folders, in this repo).
export function summarize(repo: string, file: string, text: string, sections: Pick<SectionConfig, 'id' | 'paths' | 'repo'>[], firstRepo: string): Pipeline | null {
  let doc: unknown
  try {
    doc = load(text)
  } catch {
    return null
  }
  if (!isObj(doc)) return null
  const { triggers, paths, openEnded, kinds } = triggersOf(doc.on ?? doc['true'])
  const jobsObj = isObj(doc.jobs) ? doc.jobs : {}
  const dirs: string[] = []
  const jobs: PipelineJob[] = Object.entries(jobsObj).map(([id, j]) => {
    const o = isObj(j) ? j : {}
    const steps = Array.isArray(o.steps) ? o.steps.filter(isObj) : []
    const text = steps.map((s) => `${s.uses ?? ''}\n${s.run ?? ''}`).join('\n')
    const defaults = isObj(o.defaults) && isObj(o.defaults.run) ? o.defaults.run['working-directory'] : undefined
    for (const d of [defaults, ...steps.map((s) => s['working-directory'])]) if (typeof d === 'string' && clean(d) && clean(d) !== '.' && !d.includes('${{')) dirs.push(clean(d))
    for (const m of text.matchAll(/\bcd\s+([\w./-]+)/g)) if (clean(m[1]) && clean(m[1]) !== '.') dirs.push(clean(m[1]))
    // A name built from expressions (\${{ … }}) reads as what's left, or the job's id.
    const named = typeof o.name === 'string' ? o.name.replace(/\$\{\{[\s\S]*?\}\}/g, '').replace(/\(\s*\)|[\s—–-]+$/g, '').replace(/\s{2,}/g, ' ').trim() : ''
    return { id, name: named || id, needs: list(o.needs), deploys: deploysOf(text), ...(typeof o.uses === 'string' ? { calls: o.uses } : {}) }
  })
  const deploys = [...new Set(jobs.flatMap((j) => j.deploys))]
  // What it touches: the folders its filters watch (not its own workflow file), and the folders it works in.
  const watched = paths.filter((p) => !p.startsWith('!') && !p.startsWith('.github/')).map(globBase)
  const everything = watched.includes('') || (openEnded && !dirs.length)
  const bases = [...watched.filter((b) => b !== ''), ...dirs]
  const mine = sections.filter((s) => (s.repo ?? firstRepo) === repo)
  const touches = everything
    ? []
    : mine.filter((s) => (s.paths ?? []).some((np) => bases.some((b) => touchesPath(b, clean(np))))).map((s) => s.id)
  return {
    id: `wf:${repo}:${file}`,
    repo,
    file,
    name: typeof doc.name === 'string' ? doc.name : file.replace(/^.*\//, ''),
    triggers,
    paths,
    jobs,
    deploys,
    touches,
    everything,
    kind: deploys.some((d) => !d.endsWith('preview')) ? 'deploy' : kinds.has('pr') || kinds.has('push') ? 'checks' : 'manual'
  }
}

export function readPipelines(project: ProjectConfig): Pipeline[] {
  const out: Pipeline[] = []
  const sections = project.sections.filter((s) => s.enabled)
  const first = project.repos[0]?.id ?? 'main'
  for (const r of project.repos) {
    const dir = join(r.path, '.github', 'workflows')
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir).filter((x) => /\.ya?ml$/.test(x)).sort()) {
      try {
        const p = summarize(r.id, `.github/workflows/${f}`, readFileSync(join(dir, f), 'utf8'), sections, first)
        if (p) out.push(p)
      } catch {
        // an unreadable workflow is left out
      }
    }
  }
  // A job that calls another workflow in the repo (uses: ./.github/workflows/x.yml) ships what it ships.
  for (const p of out)
    for (const j of p.jobs) {
      const callee = j.calls && out.find((q) => q.repo === p.repo && j.calls!.replace(/^\.\//, '') === q.file)
      if (!callee) continue
      j.deploys = [...new Set([...j.deploys, ...callee.deploys])]
      p.deploys = [...new Set([...p.deploys, ...callee.deploys])]
      if (p.deploys.some((d) => !d.endsWith('preview'))) p.kind = 'deploy'
    }
  return out
}

// What's been said about the CI/CD (ProjectConfig.pipelines) laid over what the workflow files show: a
// note on a workflow adds its deployments and environments, and its nodes replace the ones its filters
// matched; a note no workflow has is a pipeline of its own (a host's git integration, with no file).
export function withNotes(found: Pipeline[], project: Pick<ProjectConfig, 'pipelines' | 'deployments' | 'repos'>): Pipeline[] {
  const notes = new Map((project.pipelines ?? []).map((n) => [n.id, n]))
  const host = (ids?: string[]): string[] => [...new Set((ids ?? []).flatMap((id) => project.deployments?.find((d) => d.id === id)?.host ?? []))]
  const said = (n: PipelineNote): Partial<Pipeline> => ({
    ...(n.deployments?.length ? { deployments: n.deployments } : {}),
    ...(n.environments?.length ? { environments: n.environments } : {}),
    ...(n.notes ? { notes: n.notes } : {})
  })
  const out = found.map((p): Pipeline => {
    const n = notes.get(p.id)
    if (!n) return p
    const deploys = [...new Set([...p.deploys, ...host(n.deployments)])]
    return { ...p, ...said(n), deploys, ...(n.nodes ? { touches: n.nodes, everything: false } : {}), ...(n.deployments?.length ? { kind: 'deploy' as const } : {}) }
  })
  const known = new Set(found.map((p) => p.id))
  for (const n of project.pipelines ?? []) {
    if (known.has(n.id)) continue
    out.push({
      id: n.id,
      repo: n.repo ?? project.repos[0]?.id ?? '',
      file: '',
      name: n.name ?? n.id,
      triggers: n.trigger ? [n.trigger] : [],
      paths: [],
      jobs: [],
      deploys: host(n.deployments),
      touches: n.nodes ?? [],
      everything: false,
      kind: n.deployments?.length ? 'deploy' : n.trigger ? 'checks' : 'manual',
      ...said(n),
      stated: true
    })
  }
  return out
}
