import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
  type PrecacheEntry,
} from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { toAppPath } from '../shared/appPath'
import { parsePushMessage } from '../shared/pushMessage'

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (PrecacheEntry | string)[]
}

// Only the app's own files are cached. Never add runtime caching here: API responses hold
// personal data and must always come from the network.
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api(\/|$)/, /^\/assets\//],
  }),
)

self.addEventListener('message', (event: ExtendableMessageEvent) => {
  const data: unknown = event.data
  if (typeof data === 'object' && data !== null && 'type' in data && data.type === 'SKIP_WAITING') {
    void self.skipWaiting()
  }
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
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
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
