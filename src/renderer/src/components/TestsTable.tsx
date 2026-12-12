import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ClipboardList, Search } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Kind, Snapshot, TestCase } from '../../../shared/types'
import { KINDS, KIND_LABEL } from '../../../shared/types'
import { fmt, plural } from '../util'

// Specs: every test the read found, by name, in one table. Search matches the name, its describe
// blocks and the file. Rows are drawn only while on screen, so ten thousand tests scroll smoothly.

type SortKey = 'test' | 'kind' | 'section' | 'file'
const ROW = 36

export default function TestsTable({ snapshot, web, onPick }: { snapshot: Snapshot; web?: string; onPick: (id: string) => void }): JSX.Element {
  const all = snapshot.tests ?? []
  const names = useMemo(() => new Map(snapshot.surfaces.map((s) => [s.id, s.name])), [snapshot])
  // Sections sort in map order (front doors first, "Everything else" last), not alphabetically.
  const order = useMemo(() => new Map(snapshot.surfaces.map((s, i) => [s.id, s.id === '_other' ? 1e6 : i])), [snapshot])
  const [query, setQuery] = useState('')
  const q = useDeferredValue(query.trim().toLowerCase())
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [section, setSection] = useState('all')
  const [skipped, setSkipped] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; up: boolean }>({ key: 'section', up: true })

  // Everything but the kind filter, so the kind counts show what picking each would give.
  const searched = useMemo(
    () =>
      all.filter(
        (t) =>
          (section === 'all' || t.section === section) &&
          (!skipped || t.skip) &&
          (!q || t.name.toLowerCase().includes(q) || t.suite?.toLowerCase().includes(q) || t.file.toLowerCase().includes(q))
      ),
    [all, section, skipped, q]
  )
  const kindCounts = useMemo(() => {
    const c: Partial<Record<Kind, number>> = {}
    for (const t of searched) c[t.kind] = (c[t.kind] ?? 0) + 1
    return c
  }, [searched])
  const rows = useMemo(() => {
    const out = kind === 'all' ? [...searched] : searched.filter((t) => t.kind === kind)
    const key = (t: TestCase): string => (sort.key === 'test' ? `${t.suite ?? ''} ${t.name}` : sort.key === 'kind' ? t.kind : t.file)
    const cmp = (a: TestCase, b: TestCase): number =>
      sort.key === 'section' ? (order.get(a.section) ?? 1e5) - (order.get(b.section) ?? 1e5) : key(a).localeCompare(key(b))
    out.sort((a, b) => cmp(a, b) * (sort.up ? 1 : -1) || a.file.localeCompare(b.file) || a.line - b.line)
    return out
  }, [searched, kind, sort, order])
  const sections = useMemo(() => {
    const c = new Map<string, number>()
    for (const t of all) c.set(t.section, (c.get(t.section) ?? 0) + 1)
    return [...c].sort((a, b) => (order.get(a[0]) ?? 1e5) - (order.get(b[0]) ?? 1e5))
  }, [all, order])
  const skipCount = useMemo(() => all.filter((t) => t.skip).length, [all])

  // Windowing: only the rows in view, plus a few either side.
  const scroller = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 800 })
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const update = (): void => setView({ top: el.scrollTop, height: el.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    el.addEventListener('scroll', update, { passive: true })
    return () => (ro.disconnect(), el.removeEventListener('scroll', update))
  }, [])
  useEffect(() => {
    // Braces matter: scrollTo returns a Promise in this Chromium, and an effect must not return one.
    scroller.current?.scrollTo({ top: 0 })
  }, [q, kind, section, skipped, sort])
  const first = Math.max(0, Math.floor(view.top / ROW) - 10)
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW) + 10)

  const head = (key: SortKey, label: string): JSX.Element => (
    <button type="button" className={`th${sort.key === key ? ' on' : ''}`} onClick={() => setSort((s) => ({ key, up: s.key === key ? !s.up : true }))}>
      {label}
      {sort.key === key && <span aria-hidden="true">{sort.up ? ' ↑' : ' ↓'}</span>}
    </button>
  )
  const open = (t: TestCase): void => {
    if (web && snapshot.sha) window.floodlight.openExternal(`${web}/blob/${snapshot.sha}/${t.file}#L${t.line}`)
  }

  if (!all.length)
    return (
      <div data-tw className="grid flex-1 place-items-center p-10">
        <div className="flex max-w-sm flex-col items-center gap-2 text-center">
          <ClipboardList className="size-6 text-muted-foreground" />
          <p className="text-[13px] text-muted-foreground">No tests by name yet. They appear after the next read of the branch.</p>
        </div>
      </div>
    )

  return (
    <div className="tests">
      <div data-tw className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-[1_1_320px] max-w-[560px]">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="h-9 pl-8" type="search" placeholder={`Search ${fmt(all.length)} tests, describe blocks and files`} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
        </div>
        <ToggleGroup type="single" className="h-9" value={kind} onValueChange={(v) => v && setKind(v as typeof kind)} aria-label="Kind">
          <ToggleGroupItem value="all" className="h-7">
            All <span className="font-mono text-[11px] opacity-60">{fmt(searched.length)}</span>
          </ToggleGroupItem>
          {KINDS.filter((k) => all.some((t) => t.kind === k)).map((k) => (
            <ToggleGroupItem key={k} value={k} className="h-7" title={KIND_LABEL[k]}>
              {k === 'e2e' ? 'E2E' : k[0].toUpperCase() + k.slice(1)} <span className="font-mono text-[11px] opacity-60">{fmt(kindCounts[k] ?? 0)}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <NativeSelect className="max-w-[260px] [&_select]:h-9" value={section} onChange={(e) => setSection(e.target.value)} aria-label="Section">
          <option value="all">All sections</option>
          {sections.map(([id, n]) => (
            <option key={id} value={id}>
              {names.get(id) ?? id} ({fmt(n)})
            </option>
          ))}
        </NativeSelect>
        {skipCount > 0 && (
          <Label className="ml-1 cursor-pointer font-normal">
            <Checkbox checked={skipped} onCheckedChange={(c) => setSkipped(c === true)} />
            Skipped only ({fmt(skipCount)})
          </Label>
        )}
      </div>

      <div className="tests-table" role="table" aria-rowcount={rows.length}>
        <div className="tr thead" role="row">
          {head('test', 'Test')}
          {head('kind', 'Kind')}
          {head('section', 'Section')}
          {head('file', 'File')}
        </div>
        <div className="tbody" ref={scroller}>
          <div style={{ height: rows.length * ROW, position: 'relative' }}>
            {rows.slice(first, last).map((t, i) => (
              <div key={`${t.file}:${t.line}:${t.name}`} className={`tr${t.skip ? ' skip' : ''}`} role="row" style={{ top: (first + i) * ROW }}>
                <span className="td test" title={[t.suite, t.name].filter(Boolean).join(' › ')}>
                  {t.suite && <span className="suite">{t.suite} › </span>}
                  <span className="name">{t.name}</span>
                  {t.skip && <span className="tag">skipped</span>}
                </span>
                <span className={`td kind k-${t.kind}`}>{t.kind === 'e2e' ? 'E2E' : t.kind}</span>
                <button type="button" className="td section" onClick={() => onPick(t.section)} title="Show on the map">
                  {names.get(t.section) ?? t.section}
                </button>
                {web && snapshot.sha ? (
                  <a className="td file" href={`${web}/blob/${snapshot.sha}/${t.file}#L${t.line}`} onClick={(e) => (e.preventDefault(), open(t))} title={`${t.file}:${t.line}`}>
                    <FileName path={t.file} line={t.line} />
                  </a>
                ) : (
                  <span className="td file" title={`${t.file}:${t.line}`}>
                    <FileName path={t.file} line={t.line} />
                  </span>
                )}
              </div>
            ))}
          </div>
          {rows.length === 0 && <p className="tests-empty">No tests match.</p>}
        </div>
      </div>
      <p className="tests-foot">
        {plural(rows.length, 'test')}
        {rows.length !== all.length && ` of ${fmt(all.length)}`} · names as written in the code, so a title built at runtime shows its template
      </p>
    </div>
  )
}

// The folder fades and truncates first; the file name and line stay readable.
function FileName({ path, line }: { path: string; line: number }): JSX.Element {
  const cut = path.lastIndexOf('/') + 1
  return (
    <>
      <span className="dir">{path.slice(0, cut)}</span>
      <span className="base">
        {path.slice(cut)}:{line}
      </span>
    </>
  )
}
