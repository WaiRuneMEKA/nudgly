import {
  cleanupOutdatedCaches,
  PrecacheController,
  PrecacheRoute,
  type PrecacheEntry,
} from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { toAppPath } from '../shared/appPath'
import { parsePushMessage } from '../shared/pushMessage'
import { KEEP_MAC_FILES } from './lib/macFiles'

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (PrecacheEntry | string)[]
}

// Only the app's own files are cached. Never add runtime caching here: API responses hold
// personal data and must always come from the network.
cleanupOutdatedCaches()
const files = self.__WB_MANIFEST
const precache = new PrecacheController()
precache.addToCacheList(files)

/** The month, week and day of the Mac, with FullCalendar. The name comes from mac/EventGrid.tsx. */
const isMacFile = (url: string) => /\/assets\/EventGrid-[^/]+$/.test(url)

const openPrecache = () => self.caches.open(precache.strategy.cacheName)

async function keepMacFiles() {
  const cache = await openPrecache()
  const urls = precache.getCachedURLs().filter(isMacFile)
  const kept = await Promise.all(urls.map((url) => cache.match(url)))
  await cache.addAll(urls.filter((_url, index) => !kept[index]))
}

// Every device gets the other files. A new version brings those of the Mac to a device that has them.
self.addEventListener('install', (event) => {
  const install = async () => {
    const cached = await (await openPrecache()).keys()
    const isMac = cached.some(({ url }) => isMacFile(url))
    const installer = new PrecacheController()
    installer.addToCacheList(
      files.filter((file) => isMac || !isMacFile(`/${typeof file === 'string' ? file : file.url}`)),
    )
    await installer.install(event)
  }
  event.waitUntil(install())
})
self.addEventListener('activate', (event) => {
  event.waitUntil(precache.activate(event))
})

registerRoute(new PrecacheRoute(precache))
registerRoute(
  new NavigationRoute(precache.createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api(\/|$)/, /^\/assets\//],
  }),
)

self.addEventListener('message', (event: ExtendableMessageEvent) => {
  const data: unknown = event.data
  if (typeof data !== 'object' || data === null || !('type' in data)) return
  if (data.type === 'SKIP_WAITING') void self.skipWaiting()
  if (data.type === KEEP_MAC_FILES) event.waitUntil(keepMacFiles())
})

function readPushText(data: PushMessageData | null): string {
  try {
    return data?.text() ?? ''
  } catch {
    return ''
  }
}

// Browsers with Declarative Web Push (iOS 18.4 and later) show the message themselves and do not
// send this event. In the others every push must end in a visible notification, or the browser may
// take the permission away.
self.addEventListener('push', (event) => {
  const { title, body, url, tag } = parsePushMessage(readPushText(event.data), self.location.origin)
  event.waitUntil(
    self.registration
      .showNotification(title, {
        body,
        icon: '/icons/icon-192.png',
        data: { url },
        ...(tag !== undefined && { tag }),
      })
      .catch(() => self.registration.showNotification(title)),
  )
})

async function openApp(path: string) {
  const windows = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  })
  const existing = windows.find((client) => client.visibilityState === 'visible') ?? windows[0]
  if (!existing) {
    await self.clients.openWindow(path)
    return
  }
  // The page changes the route itself (src/lib/notificationClicks.ts), which keeps its state.
  existing.postMessage({ type: 'OPEN_PATH', path })
  try {
    await existing.focus()
  } catch {
    await self.clients.openWindow(path)
  }
}

// Not used for declarative messages on iOS: there the system opens the URL of the message itself.
// That is why they are declarative, because iOS often does not send this event to an installed app
// (WebKit bugs 268797 and 282935).
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data: unknown = event.notification.data
  const url = typeof data === 'object' && data !== null && 'url' in data ? data.url : undefined
  event.waitUntil(openApp(toAppPath(url, self.location.origin) ?? '/'))
})
