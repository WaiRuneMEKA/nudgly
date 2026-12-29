import type { BrowserContext, Page } from '@playwright/test'

/** Of the device that installDevice() describes */
export const OWN_ENDPOINT = 'https://push.example.com/own'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

const ANDROID =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'

interface Device {
  isIphone?: boolean
  isAndroid?: boolean
  hasSubscription?: boolean
  permission?: NotificationPermission
  /** What the user answers when the browser asks. The test gives the answer with answerPermission(). */
  answer?: NotificationPermission
}

/**
 * The browser says that notifications are on, and as an iPhone also that the app is installed. With another
 * permission, it asks for it and can subscribe after that.
 */
export async function installDevice(
  context: BrowserContext,
  {
    isAndroid = false,
    isIphone = !isAndroid,
    permission = 'granted',
    hasSubscription = permission === 'granted',
    answer = 'granted',
  }: Device = {},
) {
  await context.addInitScript(
    ({ userAgent, isStandalone, endpoint, ownEndpoint, permission, answer }) => {
      const define = (target: object, name: string, get: () => unknown) =>
        Object.defineProperty(target, name, { configurable: true, get })
      if (userAgent !== null) define(navigator, 'userAgent', () => userAgent)
      if (isStandalone) define(navigator, 'standalone', () => true)
      const notification = {
        permission,
        requestPermission: () => {
          const { askedCount = 0 } = window as { askedCount?: number }
          Object.assign(window, { askedCount: askedCount + 1 })
          return new Promise<NotificationPermission>((resolve) => {
            Object.assign(window, {
              answerPermission: () => {
                notification.permission = answer
                resolve(answer)
              },
            })
          })
        },
      }
      define(window, 'Notification', () => notification)
      define(window, 'PushManager', () => function PushManager() { /* Only has to be there */ })
      const createSubscription = (address: string) => ({
        endpoint: address,
        options: { applicationServerKey: null },
        toJSON: () => ({ endpoint: address, keys: { p256dh: 'p', auth: 'a' } }),
        unsubscribe: () => {
          subscription = null
          return Promise.resolve(true)
        },
      })
      let subscription: object | null = endpoint === null ? null : createSubscription(endpoint)
      const registration = {
        pushManager: {
          getSubscription: () => Promise.resolve(subscription),
          subscribe: () => Promise.resolve((subscription = createSubscription(ownEndpoint))),
        },
        getNotifications: () => {
          const tags = (window as { shownTags?: string[] }).shownTags ?? []
          return Promise.resolve(tags.map((tag) => ({ tag })))
        },
      }
      navigator.serviceWorker.getRegistration = () =>
        Promise.resolve(registration as unknown as ServiceWorkerRegistration)
      define(navigator.serviceWorker, 'ready', () => Promise.resolve(registration))
    },
    {
      userAgent: isIphone ? IPHONE : isAndroid ? ANDROID : null,
      isStandalone: isIphone,
      endpoint: hasSubscription ? OWN_ENDPOINT : null,
      ownEndpoint: OWN_ENDPOINT,
      permission,
      answer,
    },
  )
}

/** The user answers the question of the browser. */
export const answerPermission = (page: Page) =>
  page.evaluate(() => {
    ;(window as unknown as { answerPermission: () => void }).answerPermission()
  })

/** How often the browser was asked for the permission */
export const countAsked = (page: Page) =>
  page.evaluate(() => (window as { askedCount?: number }).askedCount ?? 0)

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
