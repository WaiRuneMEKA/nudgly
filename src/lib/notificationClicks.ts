import { toAppPath } from '../../shared/appPath'

export interface NotificationClicks {
  /** Calls the listener with the path of each tapped notification, also one that came earlier. */
  subscribe: (listener: (path: string) => void) => () => void
  /** How many there were so far */
  count: () => number
}

/**
 * Receives the messages that src/sw.ts sends when a notification is tapped while the app is open.
 * Create it while the page loads: messages that arrive before React is ready are kept.
 */
export function createNotificationClicks(container: ServiceWorkerContainer): NotificationClicks {
  let listener: ((path: string) => void) | undefined
  let waitingPath: string | undefined
  let count = 0

  container.addEventListener('message', (event: MessageEvent<unknown>) => {
    const { data } = event
    if (typeof data !== 'object' || data === null) return
    if (!('type' in data) || data.type !== 'OPEN_PATH' || !('path' in data)) return
    const path = toAppPath(data.path, window.location.origin)
    if (path === null) return
    count += 1
    if (listener) listener(path)
    else waitingPath = path
  })

  return {
    subscribe(next) {
      listener = next
      if (waitingPath !== undefined) next(waitingPath)
      waitingPath = undefined
      return () => {
        if (listener === next) listener = undefined
      }
    },
    count: () => count,
  }
}
