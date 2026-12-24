import { createContext, useContext, type RefObject } from 'react'
import { matchPath, useLocation, useNavigate, type Location } from 'react-router'
import { announceTraversal } from '../lib/browserTransition'

/**
 * Details, search and sheets open on top of the page that they come from, which stays as it is below
 * them. The location of that page travels in the history state, so this also survives a reload.
 */
interface LayerState {
  below: Location
  /** Steps back in the history to the page below. A sheet can have pages of its own. */
  steps: number
}

export interface Layer {
  location: Location
  /** A sheet leaves the page below visible at the top. */
  kind: 'page' | 'sheet'
}

const SHEETS = ['/new', '/items/:id/edit', '/calendars/*', '/settings']

const getKind = ({ pathname }: Location): Layer['kind'] =>
  SHEETS.some((path) => matchPath(path, pathname)) ? 'sheet' : 'page'

/** The calendar stays visible until there is something to search for. */
export const isSearch = ({ location }: Layer) => location.pathname === '/search'

function getState({ state }: Location): LayerState | null {
  const value: unknown = state
  // Only this file writes these states.
  return typeof value === 'object' && value !== null && 'below' in value
    ? (value as LayerState)
    : null
}

/** What lies below a page that was opened by its address, or null for one that stands alone. */
function getDefaultBelow(location: Location): Location | null {
  if (getKind(location) === 'page') return null
  const id = matchPath('/items/:id/edit', location.pathname)?.params.id
  return {
    ...location,
    pathname: id === undefined ? '/' : `/items/${id}`,
    search: id === undefined ? '' : location.search,
    hash: '',
    state: null,
    key: 'below',
  }
}

/** Everything that is open, the page at the bottom first. */
export function getLayers(location: Location): Layer[] {
  const below = getState(location)?.below ?? getDefaultBelow(location)
  const layer: Layer = { location, kind: getKind(location) }
  return below ? [...getLayers(below), layer] : [layer]
}

/** What a page with unsaved changes does when its sheet is pulled down. */
export interface PullDown {
  isBlocked: boolean
  ask: () => void
}

export interface LayerControl {
  isTop: boolean
  /**
   * Goes back to the page below. Does nothing and returns false when this layer is not on top any more,
   * for example after waiting for an answer.
   */
  close: () => boolean
  /** Set by a page that can have unsaved changes */
  pullDownRef: RefObject<PullDown | null>
}

export const LayerContext = createContext<LayerControl>({
  isTop: true,
  close: () => false,
  pullDownRef: { current: null },
})

export const useLayer = () => useContext(LayerContext)

/** Goes to what is below a layer. */
export function useLeave(): () => void {
  const navigate = useNavigate()
  const location = useLocation()
  return () => {
    const state = getState(location)
    if (state) {
      announceTraversal()
      void navigate(-state.steps)
    } else {
      void navigate(getDefaultBelow(location) ?? '/', { replace: true, state: null })
    }
  }
}

/** The history state for a link that opens something on top of the current page. */
export function useStateOnTop(): LayerState {
  return { below: useLocation(), steps: 1 }
}

/** The pathname of the page below, when this one was opened from it. */
export function useBelow(): string | undefined {
  return getState(useLocation())?.below.pathname
}

/** For the pages inside one sheet, such as the editor of a calendar in the list of calendars. */
export function useSheetPages(): { state: LayerState | null; goBack: (parent: string) => void } {
  const navigate = useNavigate()
  const current = getState(useLocation())
  return {
    state: current && { ...current, steps: current.steps + 1 },
    goBack(parent) {
      if (current && current.steps > 1) {
        announceTraversal()
        void navigate(-1)
      } else {
        void navigate(parent, { replace: true, state: current })
      }
    },
  }
}
