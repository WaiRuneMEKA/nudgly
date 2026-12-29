import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import type { Shortcut } from '../../../../shared/shortcuts'
import { useLayer, useStateOnTop } from '../../../app/layers'
import { getHistoryKey } from '../../../lib/browserTransition'
import { closeOpenItemFor, findEntryElements, type OpenItem } from './openItem'
import { useShortcuts } from './useShortcuts'

/** In case that going back does not happen, as in LayerStack */
const LEAVE_LIMIT_MS = 1000
/** The place in the history that is on its way out. The address changes only a moment later. */
let leavingKey: string | null = null

/** Whether another page than the drawn one comes next. What is done to the drawn one would get lost. */
export const isLeaving = (pathname: string) =>
  window.location.pathname !== pathname || leavingKey === getHistoryKey()

/** Closes a page through the history. Keys that come meanwhile wait for the page below. */
export function goBackWith(close: () => boolean) {
  if (!close()) return
  leavingKey = getHistoryKey()
  // Going forward leads to the same place again.
  const finish = () => {
    leavingKey = null
    window.clearTimeout(timer)
    window.removeEventListener('popstate', finish)
  }
  const timer = window.setTimeout(finish, LEAVE_LIMIT_MS)
  window.addEventListener('popstate', finish)
}

/** Opens something on top of a page of a Mac, which are the calendar and Tasks. */
export function useOpenOnTop() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const stateOnTop = useStateOnTop()
  /** False after another click that has opened something, which is not drawn yet, as in LayerLink. */
  return (path: string) => {
    if (isLeaving(pathname)) return false
    void navigate(path, { state: stateOnTop })
    return true
  }
}

/**
 * Runs what was asked for outside of an open item, which is saved and closed first. It stays open when
 * that fails, and nothing else happens. The page has to call takeNextAction when it is on top again.
 */
export function useRun<Actions>(actions: Actions) {
  const { isTop } = useLayer()
  const latest = useRef(actions)
  useLayoutEffect(() => {
    latest.current = actions
  })
  return (action: (actions: Actions) => void) => {
    const isWaiting =
      !isTop &&
      closeOpenItemFor(() => {
        action(latest.current)
      })
    if (!isWaiting) action(actions)
  }
}

/**
 * The focus goes back to the item, also to a new one, and when it was drawn again meanwhile. Without its
 * element, it goes to what findOther returns.
 */
export function useFocusReturn(
  openItem: OpenItem | null,
  selectedId: string | null,
  findOther?: () => HTMLElement | null | undefined,
) {
  const wasOpen = useRef(false)
  const latestFind = useRef(findOther)
  useLayoutEffect(() => {
    latestFind.current = findOther
  })
  useEffect(() => {
    const isClosed = wasOpen.current && !openItem
    wasOpen.current = openItem !== null
    if (!isClosed || selectedId === null) return
    const timer = window.setTimeout(() => {
      // Something else can have it by now.
      if (document.activeElement?.matches('body, [data-layer]') !== true) return
      const element = findEntryElements(selectedId)[0]
      const button =
        element?.closest<HTMLElement>('[role=button]') ?? element?.querySelector<HTMLElement>('a')
      const target = button ?? latestFind.current?.()
      target?.focus({ preventScroll: true })
    })
    return () => {
      window.clearTimeout(timer)
    }
  }, [openItem, selectedId])
}

/**
 * The keys that came while the address was already another one, but the page not drawn yet. That page can
 * be the other one of the two.
 */
let early: Shortcut[] = []
export function queueShortcut(shortcut: Shortcut) {
  early.push(shortcut)
}

/** The shortcuts of a page. Those that come too early wait for the page of the new address. */
export function usePageShortcuts(onShortcut: (shortcut: Shortcut) => void) {
  const { isTop } = useLayer()
  const { pathname } = useLocation()
  const handleShortcut = (shortcut: Shortcut) => {
    const isStep = shortcut.type === 'previous' || shortcut.type === 'next'
    if (!isStep && isLeaving(pathname)) {
      // Only the last one counts, and every change between the two pages before it.
      early = early.filter(({ type }) => type === 'tasks')
      // Something else can be selected by then.
      if (shortcut.type !== 'delete') early.push(shortcut)
      return
    }
    onShortcut(shortcut)
  }
  useShortcuts(isTop, handleShortcut)
  useEffect(() => {
    if (isTop && isLeaving(pathname)) return
    const [shortcut, ...others] = early
    early = isTop ? others : []
    if (isTop && shortcut) handleShortcut(shortcut)
  })
}
