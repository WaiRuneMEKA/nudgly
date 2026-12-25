/**
 * Registers the service worker and tracks whether a new version is ready.
 *
 * This replaces the register helper of vite-plugin-pwa, which reloads every open tab once any tab
 * accepts an update, and does not reload a tab that no service worker controls yet. Here a tab
 * reloads only after Update was pressed in that same tab.
 */
export interface AppUpdater {
  /** Never rejects. A failed registration is retried in the foreground and when back online. */
  start: () => Promise<void>
  subscribe: (listener: () => void) => () => void
  isUpdateReady: () => boolean
  /** Also after dismiss(): whether only an update leads to files that are still there. */
  isUpdatePending: () => boolean
  /** Activate the new version and reload this tab. */
  applyUpdate: () => void
  /**
   * Hide the prompt. It returns with a newer version, at the next launch, or when the app comes
   * back to the foreground at least 4 hours later. An installed app may never be relaunched.
   */
  dismiss: () => void
}

const HOUR_MS = 60 * 60 * 1000
const CHECK_INTERVAL_MS = HOUR_MS
const REMIND_AFTER_MS = 4 * HOUR_MS

interface Options {
  container: ServiceWorkerContainer
  scriptUrl: string
  reload: () => void
}

export function createAppUpdater({ container, scriptUrl, reload }: Options): AppUpdater {
  const listeners = new Set<() => void>()
  let started = false
  let registering = false
  let registration: ServiceWorkerRegistration | undefined
  let watchedWorker: ServiceWorker | undefined
  let updateReady = false
  // Stays true until this tab reloads: from then on a new worker is either waiting or, if another
  // tab accepted the update, already in charge.
  let updatePending = false
  // Between Update in this tab and the reload
  let isActivating = false
  let dismissedAt = 0

  function setUpdateReady(value: boolean) {
    if (updateReady === value) return
    updateReady = value
    listeners.forEach((listener) => {
      listener()
    })
  }

  function announceUpdate() {
    updatePending = true
    setUpdateReady(true)
  }

  function watchInstalling(current: ServiceWorkerRegistration) {
    const worker = current.installing
    if (!worker || worker === watchedWorker) return
    watchedWorker = worker
    worker.addEventListener('statechange', () => {
      // Without an active worker this is the first install, not an update.
      if (worker.state === 'installed' && current.active) announceUpdate()
    })
  }

  async function register() {
    if (registration || registering) return
    registering = true
    try {
      const current = await container.register(scriptUrl, { scope: '/', updateViaCache: 'none' })
      registration = current
      if (current.waiting && current.active) announceUpdate()
      watchInstalling(current)
      current.addEventListener('updatefound', () => {
        watchInstalling(current)
      })
    } catch (error) {
      console.warn('Service worker registration failed, will try again later', error)
    } finally {
      registering = false
    }
  }

  function checkForUpdate() {
    if (document.visibilityState !== 'visible') return
    if (!registration) {
      void register()
      return
    }
    registration.update().catch(() => {
      // Offline or the server is unreachable. The next check tries again.
    })
  }

  async function start() {
    if (started) return
    started = true

    // Fires in this tab when another tab accepted the update. The files of the old version are
    // gone from the cache by then, so offer a reload but leave the decision to the user.
    container.addEventListener('controllerchange', () => {
      if (!isActivating) announceUpdate()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return
      if (updatePending && Date.now() - dismissedAt >= REMIND_AFTER_MS) setUpdateReady(true)
      checkForUpdate()
    })
    window.addEventListener('online', () => {
      void register()
    })
    setInterval(checkForUpdate, CHECK_INTERVAL_MS)

    await register()
  }

  function applyUpdate() {
    if (isActivating) return
    const waiting = registration?.waiting
    if (!waiting) {
      // Active already: another tab did it, or this one did and the user kept the page, which asks
      // before it closes with changes.
      reload()
      return
    }
    isActivating = true
    const handleChange = () => {
      // "redundant" means an even newer version replaced it. Reloading is still what was asked for.
      if (waiting.state !== 'activated' && waiting.state !== 'redundant') return
      // Once only. When the user keeps the page, it reloads after another press and not before.
      waiting.removeEventListener('statechange', handleChange)
      isActivating = false
      reload()
    }
    waiting.addEventListener('statechange', handleChange)
    waiting.postMessage({ type: 'SKIP_WAITING' })
  }

  return {
    start,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    isUpdateReady: () => updateReady,
    isUpdatePending: () => updatePending,
    applyUpdate,
    dismiss() {
      dismissedAt = Date.now()
      setUpdateReady(false)
    },
  }
}
