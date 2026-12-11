import { useEffect, useRef, useState } from 'react'
import { Settings } from 'lucide-react'

export interface GearItem {
  label: string
  onClick: () => void
  danger?: boolean
  disabled?: boolean
  title?: string
}

// The options for what's selected, behind a gear in the right pane's header. The canvas stays for
// arranging; changing things happens here.
export default function GearMenu({ items, label = 'Options' }: { items: (GearItem | false | undefined)[]; label?: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation() // closes the menu only, not the selection
      setOpen(false)
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => (document.removeEventListener('mousedown', away), document.removeEventListener('keydown', esc))
  }, [open])
  const shown = items.filter((i): i is GearItem => !!i)
  return (
    <div className="gear" ref={box}>
      <button type="button" className={`gear-btn${open ? ' on' : ''}`} onClick={() => setOpen((o) => !o)} aria-label={label} aria-expanded={open} title={label}>
        <Settings size={16} strokeWidth={1.8} />
      </button>
      {open && (
        <div className="gear-menu" role="menu">
          {shown.map((i) => (
            <button
              key={i.label}
              type="button"
              role="menuitem"
              className={i.danger ? 'danger' : undefined}
              disabled={i.disabled}
              title={i.title}
              onClick={() => {
                setOpen(false)
                i.onClick()
              }}
            >
              {i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// A name or a line of text being changed: Enter or leaving the field keeps it, Escape doesn't.
export function EditField({ value, placeholder, onDone, className }: { value: string; placeholder: string; onDone: (v: string | null) => void; className: string }): JSX.Element {
  const [text, setText] = useState(value)
  const done = useRef(false)
  const finish = (v: string | null): void => {
    if (done.current) return
    done.current = true
    onDone(v === null ? null : v.trim())
  }
  return (
    <input
      className={className}
      autoFocus
      value={text}
      placeholder={placeholder}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(text)
        if (e.key === 'Escape') finish(null)
      }}
      onBlur={() => finish(text)}
      aria-label={placeholder}
    />
  )
}
