import { describe, expect, it } from 'vitest'
import { globBase, summarize, touchesPath, withNotes } from './pipelines'

const sections = [
  { id: 'edge', paths: ['apps/edge'] },
  { id: 'orch', paths: ['apps/orchestrator'] },
  { id: 'lam-a', paths: ['infrastructure/lambda-functions/a'] },
  { id: 'lam-b', paths: ['infrastructure/lambda-functions/b'] },
  { id: 'tf', paths: ['infrastructure/terraform'] }
]

describe('pipelines', () => {
  it('takes the fixed start of a glob', () => {
    expect(globBase('apps/edge/**')).toBe('apps/edge')
    expect(globBase('**')).toBe('')
    expect(globBase('apps/orchestrator/scripts/migrate.js')).toBe('apps/orchestrator/scripts/migrate.js')
    expect(globBase('infrastructure/terraform/*.md')).toBe('infrastructure/terraform')
  })
  it('matches folders either way round', () => {
    expect(touchesPath('infrastructure/lambda-functions', 'infrastructure/lambda-functions/a')).toBe(true)
    expect(touchesPath('apps/orchestrator/scripts/migrate.js', 'apps/orchestrator')).toBe(true)
    expect(touchesPath('apps/edge', 'apps/edge-shared')).toBe(false)
  })
  it('reads a deploy workflow: triggers, jobs in order, targets and touched nodes', () => {
    const yml = `
name: Edge Worker
on:
  pull_request:
    branches: [main, 'releases/**']
    paths: ['apps/edge/**', 'apps/orchestrator/scripts/migrate.js', '.github/workflows/edge.yml']
  push:
    branches: ['releases/**']
    paths: ['apps/edge/**']
  workflow_dispatch:
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - run: npm test
  deploy:
    needs: check
    steps:
      - uses: cloudflare/wrangler-action@v3
`
    const p = summarize('main', '.github/workflows/edge.yml', yml, sections, 'main')!
    expect(p.name).toBe('Edge Worker')
    expect(p.triggers).toEqual(['Pull request → main, releases/**', 'Push → releases/**', 'Manual'])
    expect(p.jobs.map((j) => [j.id, j.needs, j.deploys])).toEqual([
      ['check', [], []],
      ['deploy', ['check'], ['Cloudflare']]
    ])
    expect(p.kind).toBe('deploy')
    expect(p.touches.sort()).toEqual(['edge', 'orch'])
    expect(p.everything).toBe(false)
  })
  it('finds what a workflow works in, and marks whole-repo checks', () => {
    const tf = summarize('main', 'x.yml', `
on:
  push:
    paths: ['infrastructure/terraform/**', 'infrastructure/lambda-functions/**', '!infrastructure/terraform/*.md']
jobs:
  terraform:
    defaults: { run: { working-directory: infrastructure/terraform } }
    steps:
      - run: terraform apply -auto-approve tfplan
`, sections, 'main')!
    expect(tf.deploys).toEqual(['Terraform'])
    expect(tf.touches.sort()).toEqual(['lam-a', 'lam-b', 'tf'])
    const ci = summarize('main', 'ci.yml', `
name: CI
on:
  pull_request:
    paths: ['**', '!docs/**']
jobs:
  ci: { steps: [{ run: npm test }] }
`, sections, 'main')!
    expect(ci.everything).toBe(true)
    expect(ci.touches).toEqual([])
    expect(ci.kind).toBe('checks')
  })
  it('leaves out a file that is not YAML', () => {
    expect(summarize('main', 'bad.yml', 'on: [', sections, 'main')).toBeNull()
  })
})

describe('what was said about the CI/CD', () => {
  const wf = { id: 'wf:main:ci.yml', repo: 'main', file: 'ci.yml', name: 'CI', triggers: [], paths: [], jobs: [], deploys: [], touches: ['a'], everything: false, kind: 'checks' as const }
  const project = { repos: [{ id: 'main', name: 'r', path: '', git: {} }], deployments: [{ id: 'app', name: 'App', host: 'Vercel' }], pipelines: [{ id: 'wf:main:ci.yml', deployments: ['app'], environments: ['uat'], nodes: ['b'] }, { id: 'wf:vercel', name: 'Vercel', trigger: 'Push → main', deployments: ['app'], environments: ['default'] }] }
  it('adds to a workflow, and adds a pipeline with no file', () => {
    const [ci, vercel] = withNotes([wf], project)
    expect(ci).toMatchObject({ kind: 'deploy', deploys: ['Vercel'], deployments: ['app'], environments: ['uat'], touches: ['b'] })
    expect(vercel).toMatchObject({ id: 'wf:vercel', name: 'Vercel', file: '', triggers: ['Push → main'], deploys: ['Vercel'], kind: 'deploy', stated: true })
  })
})
