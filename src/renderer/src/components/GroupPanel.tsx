import { testsOf, coverageOf, coveragePct } from '../../../shared/extensions'
import { useEffect, useState } from 'react'
import GearMenu, { EditField } from './GearMenu'
import type { Counts, Kind, Surface } from '../../../shared/types'
import { KIND_LABEL, total } from '../../../shared/types'
import { fmt, plural } from '../util'
import { KindRing } from '../flow/nodes'
import type { Group } from '../flow/layout'
import { Plus } from 'lucide-react'
import { ListRow, Pane, PaneBlock, PaneHead, PaneNote, PaneSub, PaneTitle, RowName, Segments, Tiles } from './pane'
import { Button } from '@/components/ui/button'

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
  const items = [...g.items].sort((a, b) => total(testsOf(b)) - total(testsOf(a)) || a.name.localeCompare(b.name))
  const tests: Counts = {}
  for (const s of items) for (const [k, n] of Object.entries(testsOf(s))) tests[k as Kind] = (tests[k as Kind] ?? 0) + (n ?? 0)
  const files = items.reduce((a, s) => a + (coverageOf(s)?.files ?? 0), 0)
  const tested = items.reduce((a, s) => a + (coverageOf(s)?.tested ?? 0), 0)
  const untested = items.filter((s) => total(testsOf(s)) === 0).length
  const tiles = [...TILES, ...(['e2e', 'tooling'] as Kind[]).filter((k) => tests[k])]
  return (
    <Pane>
      <PaneHead
        eyebrow={`Selected · ${g.custom ? 'Your group' : 'Group'}`}
        action={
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
        }
        title={edit === 'name' && onRename ? <EditField value={g.label} placeholder="Name" onDone={(v) => (setEdit(null), v && v !== g.label && onRename(v))} /> : <PaneTitle>{g.label}</PaneTitle>}
      >
        {edit === 'hint' && onHint ? (
          <EditField className="h-8 text-xs font-normal" value={g.hint ?? ''} placeholder="Description" onDone={(v) => (setEdit(null), v !== null && v !== (g.hint ?? '') && onHint(v))} />
        ) : (
          g.hint && <PaneSub>{g.hint}</PaneSub>
        )}
      </PaneHead>

      {onAddSection && (
        <Button size="lg" onClick={onAddSection}>
          <Plus />
          Add a section
        </Button>
      )}

      <Tiles tiles={tiles.map((k) => ({ label: KIND_LABEL[k], value: fmt(tests[k] ?? 0), sub: plural(items.filter((s) => testsOf(s)[k]).length, 'section') }))} />

      {files > 0 && (
        <PaneBlock title="Files with a test" meta={`${fmt(tested)} of ${fmt(files)} · ${Math.round((tested / files) * 100)}%`}>
          <Segments parts={[['regression', tested], ['none', files - tested]]} height={10} label={`${tested} of ${files} files tested`} />
        </PaneBlock>
      )}

      <PaneBlock title="Sections" meta={`${plural(items.length, 'section')}${untested ? ` · ${untested} untested` : ''}`}>
        {items.length === 0 && <PaneSub>Empty. Drag sections in, or add one.</PaneSub>}
        <div>
          {items.map((s: Surface) => {
            const n = total(testsOf(s))
            return (
              <ListRow key={s.id} className="flex-row items-center gap-2.5" onClick={() => onSelect(s.id)}>
                <KindRing counts={testsOf(s)} coverage={coverageOf(s)} size={22} />
                <span className="min-w-0 flex-1">
                  <RowName name={s.name} count={`${coveragePct(s) !== undefined ? `${coveragePct(s)}% of files · ` : ''}${n ? plural(n, 'test') : 'no tests'}`} />
                </span>
              </ListRow>
            )
          })}
        </div>
      </PaneBlock>

      {layerNote && <PaneNote>{layerNote}</PaneNote>}
    </Pane>
  )
}
