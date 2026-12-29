import { useLayoutEffect, useSyncExternalStore } from 'react'

/** Questions and changes that wait for the user. Nothing may open on top of them by itself. */
let count = 0
const listeners = new Set<() => void>()

function add(change: 1 | -1) {
  count += change
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** For what waits for the user, as long as it does */
export function useUnfinished(isActive: boolean) {
  useLayoutEffect(() => {
    if (!isActive) return
    add(1)
    return () => {
      add(-1)
    }
  }, [isActive])
}

export const useHasUnfinished = () => useSyncExternalStore(subscribe, () => count > 0)
