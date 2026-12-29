import type { BrowserContext, Page } from '@playwright/test'

/** Of the device that installDevice() describes */
export const OWN_ENDPOINT = 'https://push.example.com/own'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

interface Device {
  isIphone?: boolean
  hasSubscription?: boolean
}

/** The browser says that notifications are on, and as an iPhone also that the app is installed. */
export async function installDevice(
  context: BrowserContext,
  { isIphone = true, hasSubscription = true }: Device = {},
) {
  await context.addInitScript(
    ({ userAgent, endpoint }) => {
      const define = (target: object, name: string, get: () => unknown) =>
        Object.defineProperty(target, name, { configurable: true, get })
      if (userAgent !== null) {
        define(navigator, 'userAgent', () => userAgent)
        define(navigator, 'standalone', () => true)
      }
      define(window, 'Notification', () => ({ permission: 'granted' }))
      define(window, 'PushManager', () => function PushManager() { /* Only has to be there */ })
      const subscription = endpoint === null ? null : {
        endpoint,
        options: { applicationServerKey: null },
        toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }),
      }
      const registration = {
        pushManager: { getSubscription: () => Promise.resolve(subscription) },
        getNotifications: () => {
          const tags = (window as { shownTags?: string[] }).shownTags ?? []
          return Promise.resolve(tags.map((tag) => ({ tag })))
        },
      }
      navigator.serviceWorker.getRegistration = () =>
        Promise.resolve(registration as unknown as ServiceWorkerRegistration)
    },
    {
      userAgent: isIphone ? IPHONE : null,
      endpoint: hasSubscription ? OWN_ENDPOINT : null,
    },
  )
}

/** The page gets these states one after the other, without time between them. */
export const setVisible = (page: Page, ...states: DocumentVisibilityState[]) =>
  page.evaluate((all) => {
    for (const next of all) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => next })
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    }
  }, states)

/** Another app comes to the front until that time. These notifications are still on the screen then. */
export async function leaveUntil(page: Page, time: string, shownTags: string[] = []) {
  await setVisible(page, 'hidden')
  await page.clock.setFixedTime(new Date(time))
  await page.evaluate((tags) => Object.assign(window, { shownTags: tags }), shownTags)
  await setVisible(page, 'visible')
}

/** What the service worker sends after a tap that it was told about */
export const sendOpenPath = (page: Page, path: string) =>
  page.evaluate((target) => {
    const data = { type: 'OPEN_PATH', path: target }
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data }))
  }, path)
