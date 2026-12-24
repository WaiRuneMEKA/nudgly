import { createContext, useContext } from 'react'

export interface Notice {
  text: string
  /** Pressing it also closes the notice. It can open a path on top of the current page. */
  action?: { label: string; onPress?: () => void; to?: string }
  /** Without it, the notice stays until it is closed or another one comes. */
  lastsMs?: number
}

/** The short bar at the bottom, such as "Deleted" with Undo. There is one at a time. */
export interface Notices {
  show: (notice: Notice) => void
  dismiss: () => void
  get: () => Notice | null
  subscribe: (listener: () => void) => () => void
}

export function createNotices(): Notices {
  let current: Notice | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  const set = (notice: Notice | null) => {
    clearTimeout(timer)
    current = notice
    if (notice?.lastsMs !== undefined) {
      timer = setTimeout(() => {
        set(null)
      }, notice.lastsMs)
    }
    for (const listener of listeners) listener()
  }
  return {
    show: set,
    dismiss: () => {
      set(null)
    },
    get: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export const NoticesContext = createContext<Notices>(createNotices())

export const useNotices = () => useContext(NoticesContext)
