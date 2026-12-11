import { useEffect, useState } from 'react'
import GearMenu, { EditField } from './GearMenu'
import type { Counts, Kind, Surface } from '../../../shared/types'
import { KIND_LABEL, total } from '../../../shared/types'
import { fmt, plural } from '../util'
import { KindRing } from '../flow/nodes'
import type { Group } from '../flow/layout'

interface Props {
  group: Group
  layerNote?: string // what dropping a section here does, for Floodlight's own groups
  moved: boolean // the person moved or resized it, so it can go back
  onSelect: (sectionId: string) => void
  onRename?: (label: string) => void // groups the person added
  onHint?: (hint: string) => void
  onDelete?: () => void
  onAddSection?: () => void
  onZoom: () => void
  onReset: () => void
  startRename?: boolean // just added: the name is ready to type
  onRenameStarted?: () => void
}

const TILES: Kind[] = ['unit', 'smoke', 'regression']

// The right-hand pane for a selected group: what's in it, its tests together, and what you can do with it.
export default function GroupPanel({ group: g, layerNote, moved, onSelect, onRename, onHint, onDelete, onAddSection, onZoom, onReset, startRename, onRenameStarted }: Props): JSX.Element {
  const [edit, setEdit] = useState<'name' | 'hint' | null>(startRename && onRename ? 'name' : null)
  useEffect(() => {
    if (startRename && onRename) {
      setEdit('name')
      onRenameStarted?.()
    }
  }, [startRename]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setEdit((e) => (startRename ? e : null)), [g.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const items = [...g.items].sort((a, b) => total(b.tests) - total(a.tests) || a.name.localeCompare(b.name))
  const tests: Counts = {}
  for (const s of items) for (const [k, n] of Object.entries(s.tests)) tests[k as Kind] = (tests[k as Kind] ?? 0) + (n ?? 0)
  const files = items.reduce((a, s) => a + (s.coverage?.files ?? 0), 0)
  const tested = items.reduce((a, s) => a + (s.coverage?.tested ?? 0), 0)
  const untested = items.filter((s) => total(s.tests) === 0).length
  const tiles = [...TILES, ...(['e2e', 'tooling'] as Kind[]).filter((k) => tests[k])]
  return (
    <aside className="detail">
      <div className="detail-head">
        <div className="detail-top">
          <span className="detail-eyebrow">Selected · {g.custom ? 'Your group' : 'Group'}</span>
          <GearMenu
            label="Group options"
            items={[
              onRename && { label: 'Rename', onClick: () => setEdit('name') },
              onHint && { label: g.hint ? 'Edit description' : 'Add a description', onClick: () => setEdit('hint') },
              { label: 'Zoom to it', onClick: onZoom },
              { label: 'Reset layout', onClick: onReset, disabled: !moved, title: moved ? 'Put it and its sections back where Floodlight lays them out' : 'Not moved or resized' },
              onDelete && { label: 'Delete group', onClick: onDelete, danger: true, title: "Its sections go back to Floodlight's groups" }
            ]}
          />
        </div>
        {edit === 'name' && onRename ? (
          <EditField className="title-input" value={g.label} placeholder="Name" onDone={(v) => (setEdit(null), v && v !== g.label && onRename(v))} />
        ) : (
          <h2>{g.label}</h2>
        )}
        {edit === 'hint' && onHint ? (
          <EditField className="hint-input" value={g.hint ?? ''} placeholder="Description" onDone={(v) => (setEdit(null), v !== null && v !== (g.hint ?? '') && onHint(v))} />
        ) : (
          g.hint && <span className="detail-sub">{g.hint}</span>
        )}
      </div>

      {onAddSection && (
        <button type="button" className="open-map add-section" onClick={onAddSection}>
          + Add a section
        </button>
      )}

      <div className="tiles">
        {tiles.map((k) => (
          <div key={k} className="tile">
            <span className="tile-label">{KIND_LABEL[k]}</span>
            <span className="tile-value">{fmt(tests[k] ?? 0)}</span>
            <span className="tile-label">{plural(items.filter((s) => s.tests[k]).length, 'section')}</span>
          </div>
        ))}
      </div>

      {files > 0 && (
        <div className="inside">
          <div className="inside-head">
            <h3>Files with a test</h3>
            <span>
              {fmt(tested)} of {fmt(files)} · {Math.round((tested / files) * 100)}%
            </span>
          </div>
          <span role="img" aria-label={`${tested} of ${files} files tested`} className="segments" style={{ height: 10 }}>
            {tested > 0 && <span className="seg-regression" style={{ flex: tested }} />}
            {files - tested > 0 && <span className="seg-none" style={{ flex: files - tested }} />}
          </span>
        </div>
      )}

      <div className="inside">
        <div className="inside-head">
          <h3>Sections</h3>
          <span>
            {plural(items.length, 'section')}
            {untested ? ` · ${untested} untested` : ''}
          </span>
        </div>
        {items.length === 0 && <div className="detail-sub">Empty. Drag sections in, or add one.</div>}
        <div>
          {items.map((s: Surface) => {
            const n = total(s.tests)
            return (
              <button key={s.id} type="button" className="inside-row group-row" onClick={() => onSelect(s.id)}>
                <KindRing counts={s.tests} coverage={s.coverage} size={22} />
                <span className="inside-name">
                  <span>{s.name}</span>
                  <span className="inside-count">
                    {s.coverage?.files ? `${Math.round((s.coverage.tested / s.coverage.files) * 100)}% of files · ` : ''}
                    {n ? plural(n, 'test') : 'no tests'}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {layerNote && <div className="detail-note">{layerNote}</div>}
    </aside>
  )
}
