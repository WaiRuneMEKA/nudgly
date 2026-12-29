import { notifyManager } from '@tanstack/react-query'

/**
 * Ends when the screen has what was put into the cache before. The queries and mutations tell about their
 * changes in timers, which come after their promises. This is one more of them, so it is the last.
 */
export const waitForScreen = () =>
  new Promise<void>((resolve) => {
    notifyManager.schedule(resolve)
  })
