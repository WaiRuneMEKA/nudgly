import { expect, test, type Page } from '@playwright/test'
import {
  answerPermission,
  countAsked,
  installDevice,
  leaveUntil,
  setVisible,
} from './pushDevice.ts'
import { createSampleData, type Tables } from './sampleData.ts'
import { mockSupabase, startSignedIn, SUPABASE_URL } from './supabase.ts'

const PHONE = { width: 402, height: 874 }
const MAC = { width: 1440, height: 903 }

test.use({
  viewport: PHONE,
  timezoneId: 'Asia/Bangkok',
  // Requests that pass through a service worker do not reach the mock in WebKit.
  serviceWorkers: 'block',
})

const NOW = '2026-12-23T05:20:00Z'

test.beforeEach(async ({ context, page }) => {
  await startSignedIn(context)
  await page.clock.setFixedTime(new Date(NOW))
})

const DEVICES_URL = `${SUPABASE_URL}/rest/v1/push_subscriptions**`
const SAVE = 'POST /rest/v1/rpc/save_item'
const GET_DEVICES = 'GET /rest/v1/push_subscriptions'
const TURNED_OFF = ['nudgly-push-turned-off', '1'] as const

const HERE = 'Notifications are off on this device, so this alert will not arrive here.'
const NOWHERE = 'Notifications are off on this device, and no other device will get this alert.'
const BLOCKED =
  'Notifications are blocked on this device, so this alert will not arrive here. The steps are in Settings → Notifications in Nudgly.'
const ANY = /will not arrive here|no other device will get/

async function open(page: Page, path: string, change?: (tables: Tables) => void) {
  const tables = createSampleData()
  change?.(tables)
  const requests = await mockSupabase(page, tables)
  await page.goto(path)
  return { tables, requests }
}
const removeDevices = (tables: Tables) => {
  tables.push_subscriptions = []
}

const sheet = (page: Page) => page.getByRole('dialog', { name: 'New Event' })
const menu = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('combobox', { name, exact: true })
const button = (page: Page) => page.getByRole('button', { name: 'Enable Notifications' })

/** A calendar without default alerts, and then one alert that comes in the future */
async function chooseAlert(page: Page) {
  await menu(page, 'Calendar').selectOption({ label: 'Events' })
  await menu(page, 'Alert').selectOption({ label: '30 minutes before' })
}
/** Waits until the answer about the devices has been drawn. */
async function settle(page: Page, requests: string[]) {
  await expect.poll(() => requests).toContain(GET_DEVICES)
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 100))),
  )
}

test.describe('in the sheet', () => {
  test('an Android phone that was never asked can enable them there', async ({ context, page }) => {
    await installDevice(context, { isAndroid: true, permission: 'default' })
    const { tables, requests } = await open(page, '/new?date=2026-12-23')
    await sheet(page).getByLabel('Title').fill('Picnic')
    await menu(page, 'Calendar').selectOption({ label: 'Events' })
    await expect(sheet(page).getByText(ANY)).toHaveCount(0)
    await menu(page, 'Alert').selectOption({ label: '30 minutes before' })
    await expect(sheet(page).getByText(HERE)).toBeVisible()
    await menu(page, 'Second Alert').selectOption({
      label: '10 minutes before',
    })
    await expect(sheet(page).getByText(/so these alerts will not arrive here/)).toBeVisible()
    // Only what is still to come counts.
    await menu(page, 'Second Alert').selectOption({ label: '1 day before' })
    await expect(sheet(page).getByText(/has already passed/)).toBeVisible()
    await expect(sheet(page).getByText(HERE)).toBeVisible()

    await button(page).focus()
    await button(page).press('Enter')
    await expect(button(page)).toBeDisabled()
    expect(await countAsked(page)).toBe(1)
    // The question can take the page away for a moment.
    await setVisible(page, 'hidden', 'visible')
    await answerPermission(page)
    await expect(button(page)).toHaveCount(0)
    await expect(sheet(page).getByText(ANY)).toHaveCount(0)
    await expect(
      sheet(page).getByRole('status').filter({ hasText: 'Notifications are on.' }),
    ).toBeAttached()
    await expect(menu(page, 'Alert')).toBeFocused()
    expect(tables.push_subscriptions?.map(({ device_name }) => device_name)).toEqual([
      'iPhone',
      'Android',
    ])

    await expect(sheet(page).getByLabel('Title')).toHaveValue('Picnic')
    expect(requests).not.toContain(SAVE)
    await sheet(page).getByRole('button', { name: 'Add' }).click()
    await expect(sheet(page)).toHaveCount(0)
    expect(tables.items.at(-1)).toMatchObject({ title: 'Picnic' })
  })

  test('enabling is no change of the form', async ({ context, page, browserName }) => {
    await installDevice(context, { isAndroid: true, permission: 'default' })
    // Exams have alerts already.
    await open(page, '/items/20000000-0000-4000-8000-000000000009/edit')
    await button(page).click()
    await answerPermission(page)
    await expect(button(page)).toHaveCount(0)
    // In Safari, a tap gives the focus to the sheet and not to the button, so it stays there.
    const focused = await page.evaluate(() => {
      const { activeElement: element } = document
      return {
        name: element?.getAttribute('aria-label') ?? element?.getAttribute('role'),
        isInSheet: element?.closest('[role=dialog]') != null,
        // A row draws the ring around its field.
        hasRing: [element, element?.parentElement].some(
          (one) => one != null && getComputedStyle(one).outlineStyle !== 'none',
        ),
      }
    })
    expect(focused).toEqual({
      name: browserName === 'webkit' ? expect.any(String) : 'Alert',
      isInSheet: true,
      hasRing: false,
    })
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('dialog', { name: 'Edit Event' })).toHaveCount(0)
  })

  test('a refusal leaves the steps instead of the button', async ({ context, page }) => {
    await installDevice(context, {
      isAndroid: true,
      permission: 'default',
      answer: 'denied',
    })
    await open(page, '/new?date=2026-12-23')
    await chooseAlert(page)
    await button(page).click()
    await answerPermission(page)
    await expect(sheet(page).getByText(BLOCKED)).toBeVisible()
    await expect(sheet(page).getByText('Notifications were not allowed.')).toHaveCount(0)
    await expect(button(page)).toHaveCount(0)
  })

  test('a failure says so, and the button can be used again', async ({ context, page }) => {
    await installDevice(context, { isAndroid: true, permission: 'default' })
    await open(page, '/new?date=2026-12-23', removeDevices)
    await chooseAlert(page)
    await expect(sheet(page).getByText(NOWHERE)).toBeVisible()
    await page.route(DEVICES_URL, (route) =>
      route.request().method() === 'POST' ? route.abort() : route.fallback(),
    )
    await button(page).focus()
    await button(page).press('Enter')
    await answerPermission(page)
    await expect(sheet(page).getByText(/could not be turned on/)).toBeVisible()
    await expect(button(page)).toBeFocused()

    await page.unroute(DEVICES_URL)
    await button(page).press('Enter')
    await answerPermission(page)
    await expect(button(page)).toHaveCount(0)
    await expect(sheet(page).getByText(/could not be turned on/)).toHaveCount(0)
  })

  test('a failure without any answer from the server is not a success', async ({
    context,
    page,
  }) => {
    await installDevice(context, { isAndroid: true, permission: 'default' })
    await open(page, '/new?date=2026-12-23')
    await chooseAlert(page)
    await expect(sheet(page).getByText(HERE)).toBeVisible()
    await page.route(DEVICES_URL, (route) => route.abort())
    await button(page).click()
    await answerPermission(page)
    await expect(sheet(page).getByText(/could not be turned on/)).toBeVisible()
    await expect(sheet(page).getByText(HERE)).toBeVisible()
    await expect(button(page)).toBeEnabled()
    // Also after coming back
    await leaveUntil(page, NOW)
    await expect(button(page)).toBeEnabled()
    await expect(sheet(page).getByText(HERE)).toBeVisible()
  })

  test('nothing shows when all alerts have passed', async ({ context, page }) => {
    await installDevice(context, { isAndroid: true, permission: 'default' })
    await open(page, '/new?date=2026-12-23')
    await chooseAlert(page)
    await expect(sheet(page).getByText(HERE)).toBeVisible()
    await menu(page, 'Alert').selectOption({ label: '1 day before' })
    await expect(sheet(page).getByText(/has already passed/)).toBeVisible()
    await expect(sheet(page).getByText(ANY)).toHaveCount(0)
    await expect(button(page)).toHaveCount(0)
    // The next year has one.
    await menu(page, 'Repeat').selectOption('Every Year')
    await expect(sheet(page).getByText(HERE)).toBeVisible()
  })

  test('a task that is done has no alerts to come, but its series has', async ({
    context,
    page,
  }) => {
    await installDevice(context, { isAndroid: true, permission: 'default' })
    const id = '20000000-0000-4000-8000-000000000007'
    const { tables } = await open(page, `/items/${id}/edit`, ({ occurrence_states }) => {
      occurrence_states.push(
        {
          item_id: id,
          occurrence_key: 'single',
          completed_at: NOW,
          is_cancelled: false,
        },
        {
          item_id: id,
          occurrence_key: '2026-12-23',
          completed_at: NOW,
          is_cancelled: false,
        },
      )
    })
    await menu(page, 'Alert').selectOption({ label: '30 minutes before' })
    await settle(page, [GET_DEVICES])
    await expect(page.getByRole('dialog').getByText(ANY)).toHaveCount(0)

    const essay = tables.items.find((item) => item.id === id)
    if (essay) essay.rrule = 'FREQ=DAILY'
    await page.goto(`/items/${id}/edit?occurrence=2026-12-23`)
    await menu(page, 'Alert').selectOption({ label: '30 minutes before' })
    await expect(page.getByRole('dialog').getByText(HERE)).toBeVisible()
  })

  test('a screen reader hears the notice in a region that was there before', async ({
    context,
    page,
  }) => {
    await installDevice(context, { isAndroid: true, permission: 'default' })
    await open(page, '/new?date=2026-12-23')
    await menu(page, 'Calendar').selectOption({ label: 'Events' })
    // Everything that is added to a region from now on
    await page.evaluate(() => {
      const heard: string[] = []
      Object.assign(window, { heard })
      for (const region of document.querySelectorAll('[role=dialog] [role=status]')) {
        new MutationObserver((records) => {
          for (const { addedNodes, target, type } of records) {
            const nodes = type === 'characterData' ? [target] : [...addedNodes]
            const text = nodes.map((node) => node.textContent).join('')
            if (text !== '') heard.push(text)
          }
        }).observe(region, {
          childList: true,
          characterData: true,
          subtree: true,
        })
      }
    })
    const getHeard = () =>
      page.evaluate(() => (window as unknown as { heard: string[] }).heard.join(''))
    await menu(page, 'Alert').selectOption({ label: '30 minutes before' })
    await expect(button(page)).toBeVisible()
    expect(await getHeard()).toBe(HERE)
    await menu(page, 'Second Alert').selectOption({
      label: '10 minutes before',
    })
    await expect(sheet(page).getByText(/these alerts/)).toBeVisible()
    expect(await getHeard()).toBe(`${HERE}these alerts`)
    await button(page).click()
    await answerPermission(page)
    await expect(button(page)).toHaveCount(0)
    expect(await getHeard()).toBe(`${HERE}these alertsNotifications are on.`)
  })

  test('blocked notifications have no button, and it looks again', async ({ context, page }) => {
    await installDevice(context, { isAndroid: true, permission: 'denied' })
    await open(page, '/new?date=2026-12-23')
    await chooseAlert(page)
    await expect(sheet(page).getByText(BLOCKED)).toBeVisible()
    await expect(button(page)).toHaveCount(0)
    await page.evaluate(() => Object.assign(window.Notification, { permission: 'default' }))
    await leaveUntil(page, NOW)
    await expect(sheet(page).getByText(HERE)).toBeVisible()
    await expect(button(page)).toBeVisible()
  })

  test('a phone that was turned off on purpose is left alone', async ({ context, page }) => {
    await installDevice(context, { isAndroid: true, hasSubscription: false })
    await context.addInitScript(([key, value]) => {
      localStorage.setItem(key, value)
    }, TURNED_OFF)
    const { requests } = await open(page, '/new?date=2026-12-23')
    await chooseAlert(page)
    await settle(page, requests)
    await expect(sheet(page).getByText(ANY)).toHaveCount(0)
  })

  test('without the list of devices, a phone speaks only of itself', async ({ context, page }) => {
    await installDevice(context, { isAndroid: true, permission: 'default' })
    await mockSupabase(page)
    await page.route(DEVICES_URL, (route) => route.abort())
    await page.goto('/new?date=2026-12-23')
    await chooseAlert(page)
    await expect(sheet(page).getByText(HERE)).toBeVisible()
  })
})

test.describe('in the popover of a Mac', () => {
  test.use({ viewport: MAC })
  const popover = (page: Page) => page.locator('[data-item-view]:not([data-ghost] *)')
  const expand = (page: Page) =>
    popover(page)
      .getByRole('button', { name: /^Date and time/ })
      .click()

  test('nothing shows while another device is registered', async ({ context, page }) => {
    await installDevice(context, { isIphone: false, permission: 'default' })
    const { requests } = await open(page, '/new?date=2026-12-23')
    await expand(page)
    await chooseAlert(page)
    await settle(page, requests)
    await expect(popover(page).getByText(ANY)).toHaveCount(0)
  })

  test('nothing is claimed without the list of devices', async ({ context, page }) => {
    await installDevice(context, { isIphone: false, permission: 'default' })
    await mockSupabase(page)
    let count = 0
    await page.route(DEVICES_URL, (route) => {
      count++
      return route.abort()
    })
    await page.goto('/new?date=2026-12-23')
    await expand(page)
    await chooseAlert(page)
    await expect.poll(() => count).toBeGreaterThan(0)
    await settle(page, [GET_DEVICES])
    await expect(popover(page).getByText(ANY)).toHaveCount(0)
  })

  test('without any device it can be enabled, and the item stays open', async ({
    context,
    page,
  }) => {
    await installDevice(context, { isIphone: false, permission: 'default' })
    const { requests } = await open(page, '/new?date=2026-12-23', removeDevices)
    await popover(page).getByLabel('Title').fill('Picnic')
    await expand(page)
    await menu(page, 'Calendar').selectOption({ label: 'Events' })
    await expect(popover(page).getByText(ANY)).toHaveCount(0)
    await menu(page, 'Alert').selectOption({ label: '30 minutes before' })
    await expect(popover(page).getByText(NOWHERE)).toBeVisible()

    await button(page).focus()
    await button(page).press('Enter')
    expect(await countAsked(page)).toBe(1)
    await setVisible(page, 'hidden', 'visible')
    await answerPermission(page)
    await expect(button(page)).toHaveCount(0)
    await expect(menu(page, 'Alert')).toBeFocused()
    await expect(popover(page).getByLabel('Title')).toHaveValue('Picnic')
    expect(requests).not.toContain(SAVE)
  })

  test('a new item says it before its dates are opened', async ({ context, page }) => {
    await installDevice(context, { isIphone: false, permission: 'default' })
    await open(page, '/new?date=2026-12-23', (tables) => {
      removeDevices(tables)
      for (const category of tables.categories) category.default_minutes_before = [30]
    })
    await expect(popover(page).getByText(NOWHERE)).toBeVisible()
    await button(page).click()
    await answerPermission(page)
    await expect(button(page)).toHaveCount(0)
    // Nothing was typed, so it closes without being saved.
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
  })
})
