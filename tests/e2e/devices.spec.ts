import { expect, test, type Page } from '@playwright/test'
import { installDevice, OWN_ENDPOINT } from './pushDevice.ts'
import { createSampleData, type DeviceRow } from './sampleData.ts'
import { mockSupabase, startSignedIn, SUPABASE_URL } from './supabase.ts'

test.use({
  viewport: { width: 402, height: 874 },
  hasTouch: true,
  timezoneId: 'Asia/Bangkok',
  // Requests that pass through a service worker do not reach the mock in WebKit.
  serviceWorkers: 'block',
})

test.beforeEach(async ({ context, page }) => {
  await startSignedIn(context)
  await page.clock.setFixedTime(new Date('2026-12-29T14:00:00Z'))
})

const createDevice = (id: string, name: string, change: Partial<DeviceRow> = {}): DeviceRow => ({
  id,
  endpoint: `https://push.example.com/${id}`,
  p256dh: 'p',
  auth: 'a',
  device_name: name,
  created_at: '2026-12-24T05:00:00+00:00',
  last_success_at: null,
  ...change,
})
const DEVICES_URL = `${SUPABASE_URL}/rest/v1/push_subscriptions**`

async function open(page: Page) {
  const tables = createSampleData()
  tables.push_subscriptions = [
    createDevice('phone', 'iPhone', {
      endpoint: OWN_ENDPOINT,
      last_success_at: '2026-12-29T13:42:00+00:00',
    }),
    createDevice('mac', 'Mac', { created_at: '2026-12-25T05:00:00+00:00' }),
  ]
  await mockSupabase(page, tables)
  await page.goto('/settings')
  return tables
}
const devices = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'Devices' }) })
const question = (page: Page) => page.getByRole('dialog', { name: /^Are you sure/ })

test('all devices show, and another one can be removed', async ({ context, page }) => {
  await installDevice(context)
  const urls: string[] = []
  page.on('request', (request) => urls.push(decodeURIComponent(request.url())))
  const tables = await open(page)
  await expect(devices(page)).toContainText(
    /iPhone.*Last notification Dec 29 at 20:42.*This Device.*Mac.*Added Dec 25/,
  )
  await expect(devices(page).getByRole('button')).toHaveCount(1)

  const remove = page.getByRole('button', { name: 'Remove Mac' })
  await remove.click()
  await question(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(remove).toBeFocused()
  expect(tables.push_subscriptions).toHaveLength(2)

  await remove.click()
  await question(page).getByRole('button', { name: 'Remove Device' }).click()
  await expect(remove).toHaveCount(0)
  await expect(devices(page).getByRole('heading')).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: 'Mac was removed.' })).toBeAttached()
  await expect(devices(page)).toContainText('iPhone')
  expect(tables.push_subscriptions?.map(({ id }) => id)).toEqual(['phone'])
  expect(urls.filter((url) => url.includes('push.example.com'))).toEqual([])
})

test('a device that cannot be removed stays', async ({ page }) => {
  const tables = await open(page)
  await page.route(DEVICES_URL, (route) =>
    route.request().method() === 'DELETE' ? route.abort() : route.fallback(),
  )
  // Notifications are not on in this browser, and all devices show.
  await expect(devices(page).getByRole('button')).toHaveCount(2)
  await page.getByRole('button', { name: 'Remove Mac' }).click()
  await question(page).getByRole('button', { name: 'Remove Device' }).click()
  await expect(page.getByText(/could not be removed/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Mac' })).toBeEnabled()
  expect(tables.push_subscriptions).toHaveLength(2)
})

test('without an answer there is no list, and the rest of the page works', async ({ page }) => {
  await open(page)
  await expect(devices(page)).toBeVisible()
  await page.route(DEVICES_URL, (route) => route.abort())
  await page.reload()
  await expect(page.getByText(/devices could not be loaded/)).toBeVisible()
  await expect(page.getByText('Mac', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sign Out' })).toBeEnabled()

  await page.unroute(DEVICES_URL)
  await page.getByRole('button', { name: 'Try Again' }).click()
  await expect(page.getByText('Mac', { exact: true })).toBeVisible()
})
