import { useSyncExternalStore } from 'react'
import { useMediaQuery } from '../../../lib/useMediaQuery'

/** What was chosen by hand. The calendar and Tasks share it. */
let choice: { isWide: boolean; isOpen: boolean } | null = null
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Open on wide windows, closed on narrow ones. A manual choice lasts until that changes. */
export function useSidebar() {
  const isWide = useMediaQuery('(min-width: 1024px)')
  const chosen = useSyncExternalStore(subscribe, () => choice)
  const isOpen = chosen?.isWide === isWide ? chosen.isOpen : isWide
  const toggle = () => {
    choice = { isWide, isOpen: !isOpen }
    for (const listener of listeners) listener()
  }
  return { isOpen, toggle }
}
