import { describe, expect, it } from 'vitest'
import type { ProjectConfig, Snapshot } from '../../../shared/types'
import { patchSnapshot } from './patch'

const config = (over: Partial<ProjectConfig> = {}): ProjectConfig => ({
  version: 2,
  id: 'p',
  name: 'P',
  repos: [{ id: 'main', name: 'repo', path: '/repo', git: {} }],
  sections: [
    { id: 'api', name: 'API', layer: 'interfaces', enabled: true, source: 'detected' },
    { id: 'pg', name: 'Postgres', layer: 'data', enabled: true, source: 'detected' }
  ],
  kindRules: [],
  edges: [],
  createdAt: 0,
  ...over
})
const snap: Snapshot = {
  project: 'p',
  repo: 'P',
  repoPath: '/repo',
  takenAt: 1,
  surfaces: [
    { id: 'api', name: 'API', layer: 'interfaces', ext: { testing: { counts: { unit: 5 }, files: {}, specs: [] } } },
    { id: 'pg', name: 'Postgres', layer: 'data', ext: { testing: { counts: { unit: 2 }, files: {}, specs: [] } } }
  ],
  edges: [{ from: 'api', to: 'pg', auto: true, real: 4 }],
  findings: []
}

describe('showing a change made on the map before the next read', () => {
  it('changes nothing when the read matches its configuration', () => {
    expect(patchSnapshot(snap, config())).toEqual(snap)
  })

  it('adds a new section, renames and moves one, and keeps its counts', () => {
    const c = config()
    c.sections[0] = { ...c.sections[0], name: 'Public API', layer: 'internal' }
    c.sections.push({ id: 's-1', name: 'New section', layer: 'public', audience: 'ai', enabled: true, source: 'user' })
    const out = patchSnapshot(snap, c)
    expect(out.surfaces.map((s) => [s.id, s.name, s.layer])).toEqual([
      ['api', 'Public API', 'internal'],
      ['pg', 'Postgres', 'data'],
      ['s-1', 'New section', 'public']
    ])
    expect(out.surfaces[0].ext?.testing?.counts).toEqual({ unit: 5 })
    expect(out.surfaces[2].audience).toBe('ai')
  })

  it('takes off a section turned off, with its lines', () => {
    const c = config()
    c.sections[1] = { ...c.sections[1], enabled: false }
    const out = patchSnapshot(snap, c)
    expect(out.surfaces.map((s) => s.id)).toEqual(['api'])
    expect(out.edges).toEqual([])
  })

  it('draws lines from the configuration, in place of Floodlight’s own for the same pair', () => {
    const out = patchSnapshot(snap, config({ edges: [{ from: 'api', to: 'pg', label: 'writes', mocked: true }] }))
    expect(out.edges).toEqual([{ from: 'api', to: 'pg', label: 'writes', mocked: true }])
  })
})
