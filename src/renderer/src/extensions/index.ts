import { pagesView, screenshotsView } from './pages'
import type { Snapshot, Surface } from '../../../shared/types'
import { extensionMeta, type ExtensionId } from '../../../shared/extensions'
import { techText } from '../flow/layout'
import { testingView } from './testing'
import { errorsView } from './errors'
import type { CardFace, ExtensionPage, ExtensionView, LensContext, MapLens, Slot } from './types'

export type { Addressing, Slot, CardFace, CardPart, ExtensionPage, ExtensionView, LensContext, MapLens, PageProps, PaneProps } from './types'

// Every extension's view, in the order its blocks show in the node pane. Code has none of its own yet.
export const VIEWS: ExtensionView[] = [testingView, pagesView, screenshotsView, errorsView] // Cost and Performance: back with a real source

// The map with no extension colouring it: what each node is, and nothing more.
export const plainLens: MapLens = {
  id: 'plain',
  label: 'Nothing',
  card: (s: Surface) => ({ status: 'none', line: s.tech?.type ?? '', chipTitle: techText(s.tech) || undefined })
}

// What an extension shows on a node, or, when it still needs something there (ext.needs: "Not linked to
// Sentry", "No address for Production"), that, in the same place.
export function slotOf(v: ExtensionView, s: Surface): Slot | undefined {
  if (!v.slot) return undefined
  const base = v.slot(s)
  const need = s.ext?.needs?.[v.id]
  return need ? { label: base.label, status: 'none', text: need, title: need, setup: true } : base
}
export function cardOf(lens: MapLens, s: Surface, ctx: LensContext): CardFace {
  const need = s.ext?.needs?.[lens.id as ExtensionId]
  return need ? { status: 'none', line: need, chipTitle: need, setup: true } : lens.card(s, ctx)
}

// The views of the extensions that ran for a read (for an older read that didn't say, the ones on by default).
export function viewsFor(snapshot: Snapshot | null | undefined): ExtensionView[] {
  const ran = snapshot?.ext?.ran
  return ran ? VIEWS.filter((v) => ran.includes(v.id as ExtensionId)) : VIEWS.filter((v) => !extensionMeta(v.id).offByDefault)
}

// The lenses to pick from: each extension's that ran, then the plain map.
export const lensesFor = (snapshot: Snapshot | null | undefined): MapLens[] => [...viewsFor(snapshot).flatMap((v) => (v.lens ? [v.lens] : [])), plainLens]
export const lensById = (snapshot: Snapshot | null | undefined, id: string | undefined): MapLens => {
  const all = lensesFor(snapshot)
  return all.find((l) => l.id === id) ?? all[0]
}

// The extensions' own pages, for the sidebar.
export const pagesFor = (snapshot: Snapshot | null | undefined): ExtensionPage[] => viewsFor(snapshot).flatMap((v) => v.pages ?? [])
