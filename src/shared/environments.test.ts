import { describe, expect, it } from 'vitest'
import type { ProjectConfig, Snapshot } from './types'
import { environmentsOf, forEnvironment, pickEnvironment } from './environments'

const config = { version: 2, id: 'p', name: 'P', repos: [], kindRules: [], createdAt: 0,
  sections: [
    { id: 'web', name: 'Web', layer: 'public', enabled: true, source: 'user' },
    { id: 'api', name: 'API', layer: 'interfaces', enabled: true, source: 'user' },
    { id: 'cdn', name: 'CDN', layer: 'outside', enabled: true, source: 'user', notIn: ['dev'] }
  ],
  edges: [{ from: 'web', to: 'cdn' }, { from: 'web', to: 'api', notIn: ['dev', 'uat'] }]
} as unknown as ProjectConfig
const snap = {
  repo: 'r', repoPath: '/r', takenAt: 0,
  surfaces: config.sections.map((c) => ({ id: c.id, name: c.name, layer: c.layer })),
  edges: [{ from: 'web', to: 'cdn' }, { from: 'web', to: 'api' }],
  findings: [{ extension: 'testing', node: 'cdn', severity: 'warn', text: 'CDN has no tests' }]
} as unknown as Snapshot

describe('environments', () => {
  it('turn an older workspace\'s one "Default" into the stack, keeping its id on top', () => {
    expect(environmentsOf([{ id: 'default', name: 'Default' }]).map((e) => `${e.id}:${e.name}`)).toEqual(['default:Production', 'uat:UAT', 'dev:Dev'])
    expect(environmentsOf([{ id: 'p', name: 'Prod' }])).toEqual([{ id: 'p', name: 'Prod' }])
  })
  it('fall back to the top one when the pick is gone', () => {
    expect(pickEnvironment(environmentsOf(undefined), 'nope').name).toBe('Production')
  })
  it('show only what each environment has', () => {
    const ids = (env: string): string => { const s = forEnvironment(snap, config, env); return `${s.surfaces.map((x) => x.id)} | ${s.edges.map((e) => `${e.from}>${e.to}`)} | ${s.findings.length}` }
    expect(ids('default')).toBe('web,api,cdn | web>cdn,web>api | 1')
    expect(ids('uat')).toBe('web,api,cdn | web>cdn | 1')
    expect(ids('dev')).toBe('web,api |  | 0')
  })
})
