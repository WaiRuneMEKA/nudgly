import { createContext, useContext, type RefObject } from 'react'
import { matchPath, useLocation, useNavigate, type Location } from 'react-router'
import { announceTraversal } from '../lib/browserTransition'
import type { Layout } from './useLayout'

/**
 * Details, search and sheets open on top of the page that they come from, which stays as it is below
 * them. The location of that page travels in the history state, so this also survives a reload.
 */
interface LayerState {
  below: Location
  /** Steps back in the history to the page below. A sheet can have pages of its own. */
  steps: number
  /** Set for an item that has opened by itself, because its notification was probably tapped */
  isGuess?: boolean
}

interface OpenPage {
  location: Location
  /** A sheet leaves the page below visible at the top. On a Mac, an item lies beside the calendar. */
  kind: 'page' | 'sheet' | 'popover'
}

export interface Layer extends OpenPage {
  /** Stays the same when the window changes between the two layouts, so that typed text does too. */
  key: string
}

const SHEETS = ['/new', '/items/:id/edit', '/calendars/*', '/settings']

const ITEMS = ['/new', '/items/:id', '/items/:id/edit']
const CALENDARS = ['/', '/month/:date', '/week/:date', '/day/:date', '/year/:year']

const matches = (paths: string[], { pathname }: Location) =>
  paths.some((path) => matchPath(path, pathname))

const getKind = (location: Location): 'page' | 'sheet' =>
  matches(SHEETS, location) ? 'sheet' : 'page'

const isTasks = ({ location }: OpenPage) => location.pathname === '/tasks'

/** The calendar stays visible until there is something to search for. */
export const isSearch = ({ location }: OpenPage) => location.pathname === '/search'

function getState({ state }: Pick<Location, 'state'>): LayerState | null {
  const value: unknown = state
  // Only this file writes these states.
  return typeof value === 'object' && value !== null && 'below' in value
    ? (value as LayerState)
    : null
}

/** Of every location that is not in the history */
export const KEY_BELOW = 'below'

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
    key: KEY_BELOW,
  }
}

function getOpenPages(location: Location): OpenPage[] {
  const below = getState(location)?.below ?? getDefaultBelow(location)
  const page: OpenPage = { location, kind: getKind(location) }
  return below ? [...getOpenPages(below), page] : [page]
}

/** Below an item that was opened by its address on a Mac */
const CALENDAR: Location = { pathname: '/', search: '', hash: '', state: null, key: KEY_BELOW }

/**
 * Everything that is open, the page at the bottom first. On a Mac, an item shows beside its place in
 * the calendar, and the details that a phone has below the form are the same thing. Tasks has the same
 * shell as the calendar there, so it replaces what a phone has below it.
 */
export function getLayers(location: Location, layout: Layout): Layer[] {
  const layers = getOpenPages(location).map((page, index): Layer => ({ ...page, key: String(index) }))
  if (layout === 'phone') return layers
  const top = layers.at(-1)
  const shown = layers
    .slice(Math.max(0, layers.findLastIndex(isTasks)))
    .filter((layer) => layer === top || !matches(ITEMS, layer.location))
    .map((layer): Layer => (matches(ITEMS, layer.location) ? { ...layer, kind: 'popover' } : layer))
  if (shown[0]?.kind === 'popover') {
    shown.unshift({ location: CALENDAR, kind: 'page', key: 'calendar' })
  }
  // The calendar stays as it is when an item that was opened by its address closes.
  return shown.map((layer, index) =>
    index === 0 && matches(CALENDARS, layer.location) ? { ...layer, key: 'calendar' } : layer,
  )
}

/** What a page with unsaved changes does when its sheet is pulled down. */
export interface PullDown {
  isBlocked: boolean
  ask: () => void
}

export interface LayerControl {
  isTop: boolean
  /** Also below an open item of a Mac, but not below a page or a sheet */
  isUsable: boolean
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
  isUsable: true,
  close: () => false,
  pullDownRef: { current: null },
})

export const useLayer = () => useContext(LayerContext)

/** The steps back from an item to the calendar or Tasks on a Mac, or null when it was opened by its address. */
export function countStepsToCalendar(location: Location): number | null {
  let steps = 0
  let page = location
  while (matches(ITEMS, page) || page.pathname === '/search') {
    const state = getState(page)
    if (!state) return null
    steps += state.steps
    page = state.below
  }
  return steps
}

/** Goes to what is below a layer. */
export function useLeave(layout: Layout): () => void {
  const navigate = useNavigate()
  const location = useLocation()
  return () => {
    if (layout === 'mac' && matches(ITEMS, location)) {
      const steps = countStepsToCalendar(location)
      if (steps === null) {
        void navigate('/', { replace: true, state: null })
      } else {
        announceTraversal()
        void navigate(-steps)
      }
      return
    }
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

/**
 * How to open the item of a notification that was probably tapped. It lies on the page that was open, so
 * that nothing is lost when it is the wrong one. Only another guess is replaced, or they would pile up.
 */
export function getGuessOptions(location: Location): { replace: boolean; state: LayerState } {
  const state = getState(location)
  return state?.isGuess
    ? { replace: true, state }
    : { replace: false, state: { below: location, steps: 1, isGuess: true } }
}

/**
 * How to open the path of a notification that was certainly tapped, or null when it is open already. The
 * item takes the place of a wrong guess. The address counts, which can be ahead of the page that is drawn.
 */
export function getTapOptions(path: string): { replace?: boolean; state?: LayerState } | null {
  const { pathname, search, hash } = window.location
  if (path === pathname + search + hash) return null
  // Where the router keeps the state of a location
  const entry = window.history.state as { usr?: unknown } | null
  const state = getState({ state: entry?.usr })
  const isItem = matchPath('/items/:id', new URL(path, window.location.origin).pathname) !== null
  return isItem && state?.isGuess ? { replace: true, state } : {}
}

/** The pathname of the page below, when this one was opened from it. */
export function useBelow(): string | undefined {
  return getState(useLocation())?.below.pathname
}

/** Whether closing this page goes back in the history to the calendar. */
export function useIsOnCalendar(): boolean {
  const state = getState(useLocation())
  return state !== null && matches(CALENDARS, state.below)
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
