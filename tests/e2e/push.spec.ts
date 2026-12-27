import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { startSignedIn } from './supabase.ts'

// Only Chromium lets a test deliver a push message without a push service.
test.skip(({ browserName }) => browserName !== 'chromium', 'needs the Chrome DevTools Protocol')

// The default headless browser refuses all notifications. This one is the full Chromium.
test.use({ channel: 'chromium' })

/** Returns a function that delivers a push message to the service worker of the page. */
async function connectPush(page: Page) {
  const session = await page.context().newCDPSession(page)
  const registrationId = new Promise<string>((resolve) => {
    session.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const [registration] = registrations
      if (registration) resolve(registration.registrationId)
    })
  })
  await session.send('ServiceWorker.enable')
  const id = await registrationId
  return (data: string) =>
    session.send('ServiceWorker.deliverPushMessage', {
      origin: new URL(page.url()).origin,
      registrationId: id,
      data,
    })
}

interface Shown {
  title: string
  body: string | undefined
  data: unknown
}

async function getWorker(context: BrowserContext) {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
}

/**
 * Records each notification once the browser has accepted it. Asking getNotifications() instead is
 * unreliable: right after showing one, Chromium on macOS can report none and then forgets it.
 */
async function recordNotifications(context: BrowserContext) {
  const worker = await getWorker(context)
  await worker.evaluate(() => {
    const scope = globalThis as unknown as {
      registration: ServiceWorkerRegistration
      shown: Shown[]
    }
    const { registration } = scope
    const show = registration.showNotification.bind(registration)
    scope.shown = []
    registration.showNotification = async (title, options) => {
      await show(title, options)
      scope.shown.push({ title, body: options?.body, data: options?.data as unknown })
    }
  })
  return () => worker.evaluate(() => (globalThis as unknown as { shown: Shown[] }).shown)
}

test.beforeEach(async ({ context, page }) => {
  await context.grantPermissions(['notifications'])
  await startSignedIn(context)
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
})

test('every push shows a notification, also an empty or malformed one', async ({
  context,
  page,
}) => {
  const readShown = await recordNotifications(context)
  const deliver = await connectPush(page)
  const general = { title: 'Nudgly', body: 'Open the app to see what is new.', data: { url: '/' } }
  const createMessage = (navigate: string) =>
    JSON.stringify({
      web_push: 8030,
      notification: { title: 'Nudgly', body: 'Test', navigate, tag: navigate },
    })
  const { origin } = new URL(page.url())
  const expected: Shown[] = []
  for (const [message, notification] of [
    [
      createMessage(`${origin}/tasks`),
      { title: 'Nudgly', body: 'Test', data: { url: '/tasks' } },
    ],
    [
      createMessage('https://example.com/tasks'),
      { title: 'Nudgly', body: 'Test', data: { url: '/' } },
    ],
    ['', general],
    ['{"web_push":8030,"notification":{', general],
  ] as const) {
    await deliver(message)
    expected.push(notification)
    await expect.poll(readShown).toEqual(expected)
  }
})

test('tapping a notification routes the open window without a reload', async ({
  context,
  page,
}) => {
  await page.evaluate(() => (document.title = 'not reloaded'))
  const worker = await getWorker(context)
  // Tests cannot tap a real notification, so the worker gets an event with the same content.
  const tap = (url: string) =>
    worker.evaluate((target) => {
      const notification = { data: { url: target }, close: () => undefined }
      const event = Object.assign(new Event('notificationclick'), {
        notification,
        // Focusing a window needs a real tap and is refused here.
        waitUntil: (promise: Promise<unknown>) => void promise.catch(() => undefined),
      })
      globalThis.dispatchEvent(event)
    }, url)

  await tap('/tasks')
  await expect(page).toHaveURL('/tasks')
  await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible()

  await tap('https://example.com/tasks')
  await expect(page).toHaveURL('/')
  expect(await page.title()).toBe('not reloaded')
})
