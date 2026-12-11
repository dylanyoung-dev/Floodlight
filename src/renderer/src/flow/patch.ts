import type { ProjectConfig, Snapshot, Surface } from '../../../shared/types'

// Applies the project's configuration to a read, so a change made on the map (a new section, one moved
// to another group, a line drawn or deleted) shows at once instead of after the next read. A fresh read
// already matches its configuration, so this changes nothing then. Pure, so it's tested without React.
export function patchSnapshot(snap: Snapshot, config: ProjectConfig): Snapshot {
  if (snap.project && snap.project !== config.id) return snap
  const main = config.repos[0]?.id
  const sections = config.sections.filter((c) => c.enabled && (!c.repo || c.repo === main))
  const known = new Map<string, Surface>([...Object.values(snap.children ?? {}).flat(), ...snap.surfaces].map((s) => [s.id, s]))
  const order = new Map(snap.surfaces.map((s, i) => [s.id, i]))
  const surfaces = sections
    .map((c): Surface => {
      const s = known.get(c.id)
      const audience = c.audience ?? (c.layer === 'public' ? (s?.audience ?? 'team') : undefined)
      if (!s) return { id: c.id, name: c.name, layer: c.layer, audience, blurb: c.blurb, tech: c.tech, tests: {}, files: {}, specs: [] }
      return { ...s, name: c.name, layer: c.layer, audience, tech: c.tech }
    })
    .sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity))
  const ids = new Set(surfaces.map((s) => s.id))
  const on = (e: { from: string; to: string }): boolean => ids.has(e.from) && ids.has(e.to)
  const drawn = config.edges.filter(on)
  const auto = snap.edges.filter((e) => e.auto && on(e) && !drawn.some((d) => d.from === e.from && d.to === e.to))
  // A section taken off the map leaves the children of its parent alone: the next read puts it there.
  return { ...snap, surfaces, edges: [...drawn, ...auto] }
}
