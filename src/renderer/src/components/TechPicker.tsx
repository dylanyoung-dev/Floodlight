import { useEffect, useRef, useState } from 'react'
import type { Tech } from '../../../shared/types'
import { TECH_SERVICES, TECH_TYPES } from '../../../shared/types'
import TechIcons from '../flow/TechIcons'

// What a section is: one type and any number of services, chosen here; the map shows their icons.
// The read's guess is offered, never applied by itself.
export default function TechPicker({ value, guess, onChange }: { value?: Tech; guess?: Tech; onChange: (t: Tech | undefined) => void }): JSX.Element {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => (document.removeEventListener('mousedown', close), document.removeEventListener('keydown', esc))
  }, [open])

  const stack = value?.stack ?? []
  const set = (t: Tech): void => onChange(t.type || t.stack.length ? t : undefined)
  const toggle = (s: string): void => set({ ...value, stack: stack.includes(s) ? stack.filter((x) => x !== s) : [...stack, s] })
  const same = (a?: Tech, b?: Tech): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  const offer = guess && !same(guess, value) ? guess : undefined
  // Services the catalog doesn't list (Vercel, EventBridge, Contentful…): kept, shown and typed in by name.
  const listed = new Set(TECH_SERVICES.flatMap((g) => g.items))
  const other = stack.filter((x) => !listed.has(x))
  const [typed, setTyped] = useState('')
  const addTyped = (): void => {
    const name = typed.trim()
    if (name && !stack.includes(name)) set({ ...value, stack: [...stack, name] })
    setTyped('')
  }

  return (
    <div className="tech-picker" ref={box}>
      <button type="button" className={`tech-picker-btn${value ? '' : ' empty'}${offer && !value ? ' has-guess' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {value ? <TechIcons tech={value} size={14} /> : <span>Choose…</span>}
        {value?.type && <span className="tech-picker-type">{value.type}</span>}
        {offer && !value && <span className="tech-picker-hint" title="Floodlight has a suggestion">•</span>}
      </button>
      {open && (
        <div className="tech-pop" role="dialog" aria-label="What it is">
          {offer && (
            <div className="tech-guess">
              <span className="muted small">Looks like</span>
              <TechIcons tech={offer} size={13} labels />
              <button type="button" className="btn small-btn" onClick={() => set(offer)}>
                Use this
              </button>
            </div>
          )}
          <label className="tech-row">
            <span className="tech-row-label">Type</span>
            <select className="input" value={value?.type ?? ''} onChange={(e) => set({ stack, ...(e.target.value ? { type: e.target.value } : {}) })}>
              <option value="">None</option>
              {TECH_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          {TECH_SERVICES.map((g) => (
            <div key={g.group} className="tech-row">
              <span className="tech-row-label">{g.group}</span>
              <div className="tech-options">
                {g.items.map((s) => (
                  <button key={s} type="button" className={`tech-option${stack.includes(s) ? ' on' : ''}`} onClick={() => toggle(s)} aria-pressed={stack.includes(s)}>
                    <TechIcons tech={{ stack: [s] }} size={13} />
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="tech-row">
            <span className="tech-row-label">Other</span>
            <div className="tech-options">
              {other.map((x) => (
                <button key={x} type="button" className="tech-option on" onClick={() => toggle(x)} aria-pressed title="Click to remove">
                  <TechIcons tech={{ stack: [x] }} size={13} />
                  {x} ×
                </button>
              ))}
              <input
                className="input tech-other"
                placeholder="Add a service…"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') addTyped()
                }}
                onBlur={addTyped}
                aria-label="Add a service by name"
              />
            </div>
          </div>
          <div className="tech-pop-foot">
            <button type="button" className="link-btn" onClick={() => onChange(undefined)} disabled={!value}>
              Clear
            </button>
            <button type="button" className="btn small-btn" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
