import { CircleHelp, Settings2 } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import Musing from '../components/Musing'
import type { MapLens } from '../extensions/types'
import { forwardRef, type ComponentProps, type ReactNode } from 'react'
import { Panel } from '@xyflow/react'
import { ChevronDown } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

// What sits over every map canvas (the flow view, the layer maps, a saved flow, a schema): the bar at the
// top left (key, options, crumbs), the tools and hint at the bottom left, and the musing while it lays out ("Reticulating splines…").

// The canvas's box: the map fills it, the panels float over it.
export function Canvas({ className, ...p }: ComponentProps<'div'>): JSX.Element {
  return <div className={cn('flow relative min-h-0 min-w-0 bg-background', className)} {...p} />
}

export function MapBar({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Panel
      position="top-left"
     
      className="mx-6 my-4 flex max-w-[calc(100%-48px)] flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border bg-[var(--c-161616)]/95 px-2.5 py-1.5 text-xs text-muted-foreground shadow-[0_6px_20px_rgba(0,0,0,0.35)] backdrop-blur-sm [&_b]:font-bold [&_b]:text-foreground"
    >
      {children}
    </Panel>
  )
}

export function BarSep(): JSX.Element {
  return <span aria-hidden="true" className="text-[var(--c-444444)]">·</span>
}

// A line in the key: solid lime for real, dashed blue for mocked.
export function KeyLine({ tone, children, title }: { tone: 'real' | 'mocked'; children?: ReactNode; title?: string }): JSX.Element {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={title}>
      <i className={cn('inline-block w-[18px] border-t-2', tone === 'real' ? 'border-lime' : 'border-dashed border-mocked')} />
      {children}
    </span>
  )
}

export function BarKey({ title, children }: { title?: string; children: ReactNode }): JSX.Element {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={title}>
      {children}
    </span>
  )
}

// A text button in the bar: a crumb, "Show hidden lines".
export function BarLink({ className, ...p }: ComponentProps<'button'>): JSX.Element {
  return <button type="button" className={cn('cursor-pointer text-xs font-medium whitespace-nowrap text-lime outline-none hover:underline focus-visible:underline', className)} {...p} />
}

export function BarIcon({ className, ...p }: ComponentProps<'button'>): JSX.Element {
  return (
    <button
      type="button"
      className={cn('inline-flex h-6 w-[26px] cursor-pointer items-center justify-center rounded-md border border-input text-foreground transition-colors outline-none hover:border-lime hover:text-lime focus-visible:border-lime [&_svg]:size-4', className)}
      {...p}
    />
  )
}

// "Label: Value ▾", a menu of options.
export function BarPick<T extends string>({ label, display, value, options, onChange, title }: { label: string; display: ReactNode; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; title?: string }): JSX.Element {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" title={title} aria-label={label} className="inline-flex cursor-pointer items-center gap-1 rounded-sm whitespace-nowrap outline-none hover:text-foreground focus-visible:text-foreground data-[state=open]:text-foreground">
          {label}
          <b className="inline-flex items-center gap-0.5">
            {display}
            <ChevronDown className="size-3 text-muted-foreground" />
          </b>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" onEscapeKeyDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value}>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// Bottom left: a column of tool buttons, and a line of hints beside it.
// How to use a map, behind the ? under its tools: a title and a few lines. (Later: a link to the docs.)
export interface MapHelp {
  title: string
  items: string[]
}

// The tools in the map's corner, its help, and a line of what's going on now (adding a node, a count).
export function MapControls({ tools, help, hint }: { tools: ReactNode; help?: MapHelp; hint?: ReactNode }): JSX.Element {
  return (
    <Panel position="bottom-left" className="mb-8 ml-6 flex items-end gap-4">
      <div className="flex w-9 flex-col rounded-md border bg-[var(--c-161616)] shadow-[0_6px_20px_rgba(0,0,0,0.35)] [&>*]:border-b [&>*:last-child]:border-b-0">
        {tools}
        {help && (
          <Popover>
            <PopoverTrigger asChild>
              <MapTool aria-label="How to use this map" title="How to use this map">
                <CircleHelp />
              </MapTool>
            </PopoverTrigger>
            <PopoverContent side="right" align="end" className="w-80">
              <b className="text-[13px] font-semibold">{help.title}</b>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-xs leading-[1.45] text-muted-foreground marker:text-[var(--c-555555)]">
                {help.items.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        )}
      </div>
      {hint && <span className="text-xs leading-4 text-muted-foreground">{hint}</span>}
    </Panel>
  )
}

// A map's view options, behind a settings button among its tools: each a heading and its choices.
export interface ViewOption {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (v: string) => void
}
export function ViewMenu({ options }: { options: ViewOption[] }): JSX.Element {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <MapTool aria-label="View settings" title="View settings" className="data-[state=open]:text-lime">
          <Settings2 />
        </MapTool>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="end" className="w-60" onEscapeKeyDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        {options.map((o, i) => (
          <div key={o.label}>
            {i > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel>{o.label}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={o.value} onValueChange={o.onChange}>
              {o.options.map((x) => (
                <DropdownMenuRadioItem key={x.value} value={x.value} onSelect={(e) => e.preventDefault()}>
                  {x.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const toolClass =
  'flex size-9 cursor-pointer items-center justify-center text-foreground transition-colors outline-none first:rounded-t-[5px] last:rounded-b-[5px] hover:bg-[var(--c-1f1f1f)] hover:text-lime focus-visible:bg-[var(--c-1f1f1f)] [&_svg]:size-4'

// (Forwards its ref, so it can open a popover or menu.)
export const MapTool = forwardRef<HTMLButtonElement, ComponentProps<'button'>>(function MapTool({ className, ...p }, ref) {
  return <button ref={ref} type="button" className={cn(toolClass, className)} {...p} />
})

export function Waiting({ children = <Musing /> }: { children?: ReactNode }): JSX.Element {
  return (
    <div className="pointer-events-none absolute top-1/2 left-1/2 flex -translate-1/2 items-center gap-2 text-[13px] text-muted-foreground">
      <span className="size-1.5 animate-pulse rounded-full bg-lime" />
      {children}
    </div>
  )
}

// The bar above a level opened in place of the map (a saved flow, a schema): back, where you are, facts.
export function LevelBar({ children }: { children: ReactNode }): JSX.Element {
  return <div className="flex min-h-11 flex-wrap items-center gap-2 border-b bg-[var(--c-0d0d0d)] px-4 py-2 text-[13px] text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">{children}</div>
}

// Open or close, on a collapsed group and on an open box: a small lime square.
export const toggleClass =
  'inline-flex size-6 flex-none cursor-pointer items-center justify-center rounded-md border border-lime-dim/70 bg-[var(--c-0e1208)] p-0 text-lime transition-colors outline-none hover:border-lime hover:bg-lime hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-lime/50 [&_svg]:size-3.5'

// Which extension colours the map: one at a time.
export function LensPick({ lens, lenses, onLens }: { lens: MapLens; lenses: MapLens[]; onLens: (id: string) => void }): JSX.Element {
  return <BarPick label="Show" title="What colours the nodes: one extension at a time" display={lens.label} value={lens.id} onChange={onLens} options={lenses.map((l) => ({ value: l.id, label: l.label }))} />
}
