/**
 * The swipe from the edge of the screen in iOS moves the page itself. An animation of our own must
 * not follow it.
 */
let movedTo: string | null = null
let isOurs = false

/** The key of an entry in the history, as useLocation gives it. */
export function getHistoryKey(state: unknown = window.history.state): string {
  return typeof state === 'object' && state !== null && 'key' in state
    ? String(state.key)
    : 'default'
}

/** Call it before going back in the history from the code. */
export function announceTraversal() {
  isOurs = true
}

window.addEventListener('popstate', (event) => {
  const wasOurs = isOurs
  isOurs = false
  // Safari knows it from version 18 on. Before that, every step that is not ours counts as a swipe.
  const isMoved = (event as { hasUAVisualTransition?: boolean }).hasUAVisualTransition ?? !wasOurs
  movedTo = isMoved ? getHistoryKey(event.state) : null
})

/** Whether the browser has already shown the way to that entry of the history. */
export const isShownByBrowser = (locationKey: string) => movedTo === locationKey

/** Call it when a navigation is on the screen. What changes on that page later has its motion. */
export function forgetTraversal() {
  movedTo = null
}
