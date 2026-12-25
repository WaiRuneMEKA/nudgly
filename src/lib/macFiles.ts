/** To the service worker. */
export const KEEP_MAC_FILES = 'KEEP_MAC_FILES'

/**
 * Asks the service worker to keep the files that only a Mac needs, so that they also open offline. It does
 * not get them for every device, because an iPhone never uses them.
 */
export function keepMacFiles() {
  if (!('serviceWorker' in navigator)) return
  void navigator.serviceWorker.ready.then(({ active }) => {
    active?.postMessage({ type: KEEP_MAC_FILES })
  })
}
