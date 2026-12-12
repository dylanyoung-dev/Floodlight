import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { Workspace } from './store'
import { emptyBody } from '../shared/workspace'

const dirs: string[] = []
const open: Workspace[] = []
afterEach(() => {
  open.splice(0).forEach((w) => w.close())
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }))
})
function setup(): { file: string; device: (name: string) => Workspace } {
  const d = mkdtempSync(join(tmpdir(), 'fl-store-'))
  dirs.push(d)
  const file = join(d, 'shared', 'Shop.floodlight.json')
  const body = emptyBody('Shop')
  body.repos = [{ id: 'main', name: 'shop', url: 'https://github.com/acme/shop', mode: 'readonly' }]
  body.snapshots = { main: { floodlight: 'structure', format: 1, nodes: [{ id: 'web', name: 'Web', layer: 'public', enabled: true, source: 'detected', paths: ['apps/web'] }], lines: [], kindRules: [], schemas: {} } }
  Workspace.create(file, join(d, 'desk'), 'w-1', body, 'desk')
  return {
    file,
    device: (name) => {
      const w = new Workspace(file, join(d, name), () => name)
      open.push(w)
      return w
    }
  }
}
const rename = (w: Workspace, name: string, origin: 'app' | 'mcp' = 'app'): void => {
  const p = w.project({})
  w.apply({ ...p, sections: p.sections.map((s) => ({ ...s, name })) }, origin)
}

describe('the workspace file', () => {
  it('opens the same map on a device with no copy of the repo', () => {
    const { device } = setup()
    const p = device('laptop').project({})
    expect(p.sections.map((s) => [s.id, s.paths])).toEqual([['web', ['apps/web']]])
    expect(p.repos[0]).toMatchObject({ available: false, mode: 'readonly' })
  })

  it('shows a conflict when two devices save from the same version, and writes nothing', () => {
    const { file, device } = setup()
    const desk = device('desk')
    const laptop = device('laptop')
    rename(desk, 'Storefront')
    expect(desk.save('desk rename')).toEqual({ saved: 2 })
    rename(laptop, 'Shop web')
    expect(laptop.save('laptop rename')).toEqual({ conflict: true })
    const st = laptop.state()
    expect(st.conflict).toMatchObject({ version: 2, savedBy: 'desk', note: 'desk rename' })
    expect(st.conflict!.mine).toEqual(['node names, descriptions and edits'])
    // Nothing of the laptop's was written.
    expect(JSON.parse(readFileSync(file, 'utf8')).nodeEdits.web.name).toBe('Storefront')
    // Keeping the laptop's saves it after the desk's, which stays in the history.
    laptop.resolve('mine')
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    expect(saved.version).toBe(3)
    expect(saved.nodeEdits.web.name).toBe('Shop web')
    expect(saved.history.map((h: { version: number; savedBy: string }) => [h.version, h.savedBy])).toEqual([
      [3, 'laptop'],
      [2, 'desk'],
      [1, 'desk']
    ])
  })

  it("takes another device's save when there's nothing unsaved here", () => {
    const { device } = setup()
    const desk = device('desk')
    const laptop = device('laptop')
    rename(desk, 'Storefront')
    desk.save()
    ;(laptop as unknown as { onFileChange(): void }).onFileChange()
    expect(laptop.project({}).sections[0].name).toBe('Storefront')
    expect(laptop.state()).toMatchObject({ version: 2, unsaved: false })
  })

  it("saves a batch of Claude's changes as one version", () => {
    const { file, device } = setup()
    const desk = device('desk')
    const p = desk.project({})
    desk.apply({ ...p, sections: [...p.sections, { id: 'api', name: 'API', layer: 'internal', enabled: true, source: 'user', paths: ['apps/api'] }] }, 'mcp')
    const q = desk.project({})
    desk.apply({ ...q, edges: [{ from: 'web', to: 'api', label: 'REST' }] }, 'mcp')
    desk.recordRead('main', 'abc1234')
    expect(desk.state().unsaved).toBe(true)
    expect(desk.save('Mapped the API')).toEqual({ saved: 2 })
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    expect(saved.history).toHaveLength(2)
    expect(saved.history[0]).toMatchObject({ version: 2, note: 'Mapped the API' })
    // Claude's node and line are the read only repo's snapshot, with the commit it read.
    expect(saved.snapshots.main.nodes.map((n: { id: string }) => n.id)).toEqual(['web', 'api'])
    expect(saved.snapshots.main.lines).toEqual([{ from: 'web', to: 'api', label: 'REST', basis: 'inferred' }])
    expect(saved.snapshots.main.commit).toBe('abc1234')
  })
})
