import { expect, test, type Page } from '@playwright/test'
import { createRelativeAlert } from '../../shared/alertChoices.ts'
import { getAlertTag } from '../../shared/alertTag.ts'
import {
  installDevice,
  leaveUntil,
  OWN_ENDPOINT,
  sendOpenPath,
  setVisible,
} from './pushDevice.ts'
import { createSampleData, type Tables } from './sampleData.ts'
import { openEditSheet } from './sheets.ts'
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
  await page.clock.setFixedTime(new Date('2026-12-23T11:10:00Z'))
})

const getId = (number: number) => `20000000-0000-4000-8000-${String(number).padStart(12, '0')}`
/** Band is due at 11:15 UTC, and Secret, in a hidden calendar, at 11:20 UTC here. */
const [BAND, ESSAY, SECRET] = [6, 7, 15].map(getId) as [string, string, string]
const BAND_AT = '2026-12-23T11:15:00Z'
const AFTER_BAND = '2026-12-23T11:16:00Z'
const AFTER_BOTH = '2026-12-23T11:21:00Z'
const DAY = '/day/2026-12-23'

function createTables(change?: (tables: Tables) => unknown) {
  const tables = createSampleData()
  const secret = tables.items.find(({ id }) => id === SECRET)
  Object.assign(secret ?? {}, {
    start_at: '2026-12-23T11:20:00Z',
    end_at: '2026-12-23T12:00:00Z',
  })
  tables.reminders = [BAND, SECRET].map((item_id, index) => ({
    id: `r${index}`,
    item_id,
    ...createRelativeAlert(0),
  }))
  tables.push_subscriptions = [
    {
      id: 'phone',
      endpoint: OWN_ENDPOINT,
      p256dh: 'p',
      auth: 'a',
      device_name: 'iPhone',
      created_at: '2026-12-20T05:00:00+00:00',
      last_success_at: null,
    },
  ]
  change?.(tables)
  return tables
}

async function open(page: Page, path = DAY, change?: (tables: Tables) => void) {
  const tables = createTables(change)
  await mockSupabase(page, tables)
  await page.goto(path)
  await expect(page.getByRole('link', { name: /Band practice/ }).first()).toBeAttached()
  return tables
}
const title = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
const offer = (page: Page) => page.getByRole('link', { name: 'Open', exact: true })
const back = (page: Page) => page.getByRole('banner').getByRole('button').first()
const countHistory = (page: Page) => page.evaluate(() => window.history.length)
/** Long enough for everything that asks the browser and the mocked server */
const settle = (page: Page) => page.waitForTimeout(500)
const ITEMS_URL = `${SUPABASE_URL}/rest/v1/items?**`
const delayItems = (page: Page) =>
  page.route(ITEMS_URL, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700))
    await route.fallback()
  })

test.describe('back in the installed app of an iPhone', () => {
  test.beforeEach(({ context }) => installDevice(context))

  test('the item of the alert opens, and going back leads to the same page', async ({ page }) => {
    await open(page)
    await leaveUntil(page, AFTER_BAND)
    await expect(title(page, 'Band practice')).toBeVisible()
    await expect(page).toHaveURL(`/items/${BAND}`)
    await back(page).click()
    await expect(page).toHaveURL(DAY)

    // Only once
    await leaveUntil(page, AFTER_BAND)
    await settle(page)
    await expect(page).toHaveURL(DAY)
  })

  test('the occurrence of a series opens', async ({ page }) => {
    await open(page, DAY, (tables) => {
      const band = tables.items.find(({ id }) => id === BAND)
      Object.assign(band ?? {}, {
        start_at: '2026-12-09T11:15:00Z',
        end_at: '2026-12-09T12:15:00Z',
        rrule: 'FREQ=WEEKLY;BYDAY=WE',
      })
    })
    await leaveUntil(page, AFTER_BAND)
    await expect(page).toHaveURL(`/items/${BAND}?occurrence=2026-12-23`)
    await expect(page.getByText('Wednesday, Dec 23, 2026')).toBeVisible()
  })

  test('of several alerts the last one opens, also in a hidden calendar', async ({ page }) => {
    await open(page)
    await leaveUntil(page, AFTER_BOTH)
    await expect(title(page, 'Secret plan')).toBeVisible()
  })

  test('a notification that is still on the screen was not tapped', async ({ page }) => {
    await open(page)
    const bandTag = getAlertTag(BAND, 'single', new Date(BAND_AT))
    await leaveUntil(page, AFTER_BAND, [bandTag])
    await settle(page)
    await expect(page).toHaveURL(DAY)

    const secretTag = getAlertTag(SECRET, 'single', new Date('2026-12-23T11:20:00Z'))
    await page.clock.setFixedTime(new Date('2026-12-23T11:10:00Z'))
    await leaveUntil(page, AFTER_BOTH, [secretTag])
    await expect(title(page, 'Band practice')).toBeVisible()
  })

  test('nothing opens without an alert in that time, or for an old one', async ({ page }) => {
    await open(page)
    await leaveUntil(page, '2026-12-23T11:14:00Z')
    await settle(page)
    await expect(page).toHaveURL(DAY)
    await leaveUntil(page, '2026-12-23T12:30:00Z')
    await settle(page)
    await expect(page).toHaveURL(DAY)
  })

  test('it lies on the item that was open, and the next one takes its place', async ({ page }) => {
    await open(page)
    await page.getByRole('link', { name: /Essay/ }).click()
    await expect(page).toHaveURL(`/items/${ESSAY}`)
    await leaveUntil(page, AFTER_BAND)
    await expect(title(page, 'Band practice')).toBeVisible()
    const length = await countHistory(page)

    await leaveUntil(page, AFTER_BOTH)
    await expect(title(page, 'Secret plan')).toBeVisible()
    expect(await countHistory(page)).toBe(length)
    await expect(back(page)).toHaveText('Details')
    await back(page).click()
    await expect(page).toHaveURL(`/items/${ESSAY}`)
    await expect(title(page, 'Essay')).toBeVisible()
  })

  test('an item that is open already stays as it is', async ({ page }) => {
    await open(page)
    await page.getByRole('link', { name: /Band practice/ }).click()
    await expect(page).toHaveURL(`/items/${BAND}`)
    const length = await countHistory(page)
    await leaveUntil(page, AFTER_BAND)
    await settle(page)
    expect(await countHistory(page)).toBe(length)

    // Its form too, and nothing is offered after it.
    await page.clock.setFixedTime(new Date('2026-12-23T11:10:00Z'))
    await page.reload()
    await openEditSheet(page)
    await leaveUntil(page, AFTER_BAND)
    await settle(page)
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await settle(page)
    await expect(offer(page)).toHaveCount(0)
  })

  test('an earlier alert does not open over the item of the last one', async ({ page }) => {
    // Essay is due at 16:30 UTC, and its alert at 11:12.
    const tables = await open(page, DAY, ({ reminders }) => {
      reminders.push({ id: 'r9', item_id: ESSAY, ...createRelativeAlert(318) })
    })
    await page.getByRole('link', { name: /Band practice/ }).click()
    await expect(page).toHaveURL(`/items/${BAND}`)
    // The items that are read again are other ones.
    Object.assign(tables.items.find(({ id }) => id === BAND) ?? {}, { location: 'Hall 4', rev: 2 })
    await leaveUntil(page, AFTER_BAND)
    await expect(page.getByText('Hall 4')).toBeVisible()
    await settle(page)
    await expect(page).toHaveURL(`/items/${BAND}`)
    await expect(offer(page)).toHaveCount(0)
  })

  test('a page that is drawn while the app is hidden was not seen', async ({ page }) => {
    await open(page, DAY, ({ reminders }) => {
      reminders.push({ id: 'r9', item_id: ESSAY, ...createRelativeAlert(318) })
    })
    await setVisible(page, 'hidden')
    await page.clock.setFixedTime(new Date(AFTER_BAND))
    await page.getByRole('link', { name: /Band practice/ }).evaluate((link: HTMLElement) => {
      link.click()
    })
    await expect(title(page, 'Band practice')).toBeVisible()
    await setVisible(page, 'visible')
    // Neither its own alert nor the one before it
    await settle(page)
    await expect(page).toHaveURL(`/items/${BAND}`)
    await expect(offer(page)).toHaveCount(0)
  })

  test('a form keeps its text, and the item is offered after it', async ({ page }) => {
    await open(page)
    await page.getByRole('link', { name: 'Add', exact: true }).click()
    const form = page.getByRole('dialog', { name: 'New Event' })
    await form.getByLabel('Title').fill('Picnic')
    await leaveUntil(page, AFTER_BAND)
    await settle(page)
    await expect(form.getByLabel('Title')).toHaveValue('Picnic')
    await expect(page).toHaveURL(/^[^?]*\/new/)
    await expect(offer(page)).toHaveCount(0)

    await form.getByRole('button', { name: 'Add' }).click()
    await expect(page).toHaveURL(DAY)
    await expect(offer(page)).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: 'Band practice' })).toBeVisible()
    await offer(page).click()
    await expect(title(page, 'Band practice')).toBeVisible()
    await back(page).click()
    await expect(page).toHaveURL(DAY)
  })

  test('a question is answered first, and Settings is closed first', async ({ page }) => {
    await open(page)
    await page.getByRole('link', { name: /Essay/ }).click()
    await page.getByRole('button', { name: 'Delete Task' }).click()
    const question = page.getByRole('dialog', { name: /^Are you sure/ })
    await expect(question).toBeVisible()
    await leaveUntil(page, AFTER_BAND)
    await settle(page)
    await expect(question).toBeVisible()
    await question.getByRole('button', { name: 'Cancel' }).click()
    await expect(offer(page)).toBeVisible()
    await expect(page).toHaveURL(`/items/${ESSAY}`)

    await page.goto('/settings')
    await expect(title(page, 'Settings')).toBeVisible()
    // Without the items there is no alert. They show in the calendar below.
    await expect(page.getByText('Band practice')).toBeAttached()
    await page.clock.setFixedTime(new Date('2026-12-23T11:10:00Z'))
    await leaveUntil(page, AFTER_BAND)
    await settle(page)
    await expect(page).toHaveURL('/settings')
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(offer(page)).toBeVisible()
  })

  test('the message of the service worker opens nothing twice', async ({ page }) => {
    await open(page)
    const length = await countHistory(page)
    await leaveUntil(page, AFTER_BAND)
    await expect(title(page, 'Band practice')).toBeVisible()
    await sendOpenPath(page, `/items/${BAND}`)
    await settle(page)
    expect(await countHistory(page)).toBe(length + 1)

    // It knows better than a guess.
    await sendOpenPath(page, `/items/${SECRET}`)
    await expect(title(page, 'Secret plan')).toBeVisible()
    expect(await countHistory(page)).toBe(length + 1)
    await back(page).click()
    await expect(page).toHaveURL(DAY)
  })

  test('what another device has completed or deleted does not open', async ({ page }) => {
    // Essay is due at 16:30 UTC.
    const tables = await open(page, DAY, ({ reminders }) => {
      reminders.push({ id: 'r9', item_id: ESSAY, ...createRelativeAlert(315) })
    })
    const reads: string[] = []
    page.on('request', (request) => {
      const { pathname, searchParams } = new URL(request.url())
      if (pathname.endsWith('/items')) reads.push(searchParams.get('id') ?? 'first page')
    })
    tables.occurrence_states.push({
      item_id: ESSAY,
      occurrence_key: 'single',
      completed_at: '2026-12-23T11:15:30Z',
      is_cancelled: false,
    })
    tables.items = tables.items.filter(({ id }) => id !== BAND)
    await leaveUntil(page, AFTER_BAND)
    await expect(page.getByRole('link', { name: /Band practice/ })).toHaveCount(0)
    await settle(page)
    await expect(page).toHaveURL(DAY)
    // The return to the app reads them only once. The mock needs a second page, which is empty.
    expect(reads).toEqual(['first page', expect.stringMatching(/^gt\./)])
  })

  test('without an answer, or with a slow one, the known item opens', async ({ page }) => {
    await open(page)
    await page.route(ITEMS_URL, (route) => route.abort())
    await leaveUntil(page, AFTER_BAND)
    await expect(title(page, 'Band practice')).toBeVisible()
    await page.unroute(ITEMS_URL)
    // Never answered
    await page.route(ITEMS_URL, () => undefined)
    await leaveUntil(page, AFTER_BOTH)
    await expect(title(page, 'Secret plan')).toBeVisible()
  })

  test('hidden again at once, the time before still counts', async ({ page }) => {
    await open(page)
    await setVisible(page, 'hidden')
    await page.clock.setFixedTime(new Date('2026-12-23T11:17:00Z'))
    await setVisible(page, 'visible', 'hidden', 'visible')
    await expect(title(page, 'Band practice')).toBeVisible()
  })

  test('whoever has gone to another page meanwhile gets an offer', async ({ page }) => {
    await open(page)
    await delayItems(page)
    await leaveUntil(page, AFTER_BAND)
    await page.getByRole('link', { name: /Essay/ }).click()
    await expect(page).toHaveURL(`/items/${ESSAY}`)
    await expect(offer(page)).toBeVisible()
    await expect(page).toHaveURL(`/items/${ESSAY}`)
    await offer(page).click()
    await expect(title(page, 'Band practice')).toBeVisible()
  })

  test('nothing opens over a search that is being typed', async ({ page }) => {
    await open(page)
    await page.goto('/search')
    const field = page.getByRole('searchbox')
    await expect(field).toBeFocused()
    await delayItems(page)
    await leaveUntil(page, AFTER_BAND)
    await page.keyboard.type('garden club', { delay: 120 })
    await expect(field).toHaveValue('garden club')
    await expect(page).toHaveURL(/^[^?]*\/search/)
    await expect(offer(page)).toBeVisible()
  })

  test('after the message of the service worker, a new time away begins', async ({ page }) => {
    await open(page)
    await delayItems(page)
    await leaveUntil(page, AFTER_BAND)
    await sendOpenPath(page, `/items/${BAND}`)
    // Before the items are there
    await leaveUntil(page, AFTER_BOTH)
    await expect(title(page, 'Secret plan')).toBeVisible()
  })

  for (const way of ['by hand', 'by the service worker'] as const) {
    test(`an item that was opened ${way} after its alert does not open again`, async ({ page }) => {
      await open(page)
      await page.clock.setFixedTime(new Date('2026-12-23T11:15:10Z'))
      if (way === 'by hand') await page.getByRole('link', { name: /Band practice/ }).click()
      else await sendOpenPath(page, `/items/${BAND}`)
      await expect(title(page, 'Band practice')).toBeVisible()
      await page.goBack()
      await expect(page).toHaveURL(DAY)
      await page.clock.setFixedTime(new Date('2026-12-23T11:15:40Z'))
      await leaveUntil(page, '2026-12-23T11:19:00Z')
      await settle(page)
      await expect(page).toHaveURL(DAY)
    })
  }

  test('nothing is offered for an old alert', async ({ page }) => {
    await open(page)
    await page.getByRole('link', { name: 'Add', exact: true }).click()
    const form = page.getByRole('dialog', { name: 'New Event' })
    await expect(form).toBeVisible()
    await leaveUntil(page, AFTER_BAND)
    await settle(page)
    await leaveUntil(page, '2026-12-23T16:16:00Z')
    await settle(page)
    await form.getByRole('button', { name: 'Cancel' }).click()
    await expect(page).toHaveURL(DAY)
    await settle(page)
    await expect(offer(page)).toHaveCount(0)
  })

  test('nothing opens after the device was removed on another one', async ({ page }) => {
    await open(page, DAY, (tables) => {
      tables.push_subscriptions = []
    })
    await leaveUntil(page, AFTER_BAND)
    await settle(page)
    await expect(page).toHaveURL(DAY)
  })

  test('nothing is guessed when the message comes first', async ({ page }) => {
    await open(page)
    const length = await countHistory(page)
    await setVisible(page, 'hidden')
    await sendOpenPath(page, `/items/${SECRET}`)
    await page.clock.setFixedTime(new Date(AFTER_BAND))
    await setVisible(page, 'visible')
    await expect(title(page, 'Secret plan')).toBeVisible()
    await settle(page)
    await expect(page).toHaveURL(`/items/${SECRET}`)
    expect(await countHistory(page)).toBe(length + 1)
  })
})

for (const [name, device] of [
  ['another device than an iPhone', { isIphone: false }],
  ['an iPhone without notifications', { hasSubscription: false }],
] as const) {
  test(`nothing opens on ${name}`, async ({ context, page }) => {
    await installDevice(context, device)
    await open(page)
    await leaveUntil(page, AFTER_BAND)
    await settle(page)
    await expect(page).toHaveURL(DAY)
    await expect(offer(page)).toHaveCount(0)
  })
}

const PASSED = /already passed/

test.describe('alerts whose time has passed', () => {
  test('a new event says it, and follows the clock', async ({ page }) => {
    await mockSupabase(page, createTables())
    await page.goto('/new?date=2026-12-23')
    const form = page.getByRole('dialog', { name: 'New Event' })
    const alert = form.getByRole('combobox', { name: 'Alert', exact: true })
    // The default alerts of the first calendar have passed already. This one has none.
    await form
      .getByRole('combobox', { name: 'Calendar', exact: true })
      .selectOption({ label: 'Events' })
    // It starts at 19:00.
    await alert.selectOption({ label: '30 minutes before' })
    await expect(form.getByText(PASSED)).toHaveCount(0)
    await alert.selectOption({ label: '1 day before' })
    await expect(
      form.getByText('1 day before has already passed, so it will not be sent.'),
    ).toBeVisible()
    await alert.selectOption({ label: '30 minutes before' })
    await expect(form.getByText(PASSED)).toHaveCount(0)

    await leaveUntil(page, '2026-12-23T11:30:59Z')
    await settle(page)
    await expect(form.getByText(PASSED)).toHaveCount(0)
    await leaveUntil(page, '2026-12-23T11:31:00Z')
    await expect(form.getByText(/^30 minutes before has already passed/)).toBeVisible()
    // The next year has one.
    await form.getByRole('combobox', { name: 'Repeat', exact: true }).selectOption('Every Year')
    await expect(form.getByText(PASSED)).toHaveCount(0)
  })

  test('an end of the repeating before the start has only its own message', async ({ page }) => {
    await mockSupabase(page, createTables())
    await page.goto('/new?date=2026-12-30')
    const form = page.getByRole('dialog', { name: 'New Event' })
    const menu = (name: string) => form.getByRole('combobox', { name, exact: true })
    await menu('Calendar').selectOption({ label: 'Events' })
    await menu('Alert').selectOption({ label: '30 minutes before' })
    await menu('Repeat').selectOption('Every Day')
    await menu('End Repeat').selectOption('On Date')
    await form.getByRole('button', { name: /^End Date:/ }).click()
    // The month of the end comes first, which is the next one.
    const day = form.getByRole('button', { name: /December 29, 2026/ })
    if ((await day.count()) === 0) await form.getByRole('button', { name: /^Previous/ }).click()
    await day.click()
    await expect(form.getByText('The repeating must not end before the start.')).toBeVisible()
    await expect(form.getByText(PASSED)).toHaveCount(0)
  })

  test('an old item says it only for what was changed', async ({ page }) => {
    const alert = { id: 'r9', item_id: ESSAY, ...createRelativeAlert(1440) }
    await mockSupabase(
      page,
      createTables((tables) => tables.reminders.push(alert)),
    )
    await page.goto(`/items/${ESSAY}`)
    await openEditSheet(page)
    const form = page.getByRole('dialog', { name: 'Edit Task' })
    await expect(form.getByRole('combobox', { name: 'Alert', exact: true })).toBeVisible()
    await expect(form.getByText(PASSED)).toHaveCount(0)
    const second = form.getByRole('combobox', { name: 'Second Alert', exact: true })
    await second.selectOption({ label: '2 days before' })
    await expect(form.getByText(/^2 days before has already passed/)).toBeVisible()
  })
})

test.describe('on a Mac', () => {
  test.use({ viewport: { width: 1440, height: 903 }, hasTouch: false })

  test('a large iPad opens the item beside its place, but not while another one is open', async ({
    context,
    page,
  }) => {
    await installDevice(context)
    await mockSupabase(page, createTables())
    await page.goto('/week/2026-12-23')
    const popover = page.locator('[data-item-view]:not([data-ghost] *)')
    await expect(page.locator(`[data-entry^="${BAND}"]`).first()).toBeVisible()
    await leaveUntil(page, AFTER_BAND)
    await expect(popover.getByLabel('Title', { exact: true })).toHaveValue('Band practice')

    await popover.getByLabel('Location', { exact: true }).fill('Hall 4')
    await leaveUntil(page, AFTER_BOTH)
    await settle(page)
    await expect(popover.getByLabel('Location', { exact: true })).toHaveValue('Hall 4')
    await expect(offer(page)).toHaveCount(0)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/week/2026-12-23')
    await offer(page).click()
    await expect(popover.getByLabel('Title', { exact: true })).toHaveValue('Secret plan')
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL('/week/2026-12-23')
  })

  test('the popover says it below the alerts', async ({ page }) => {
    await mockSupabase(page, createTables())
    await page.goto('/week/2026-12-23')
    await page.locator(`[data-entry^="${BAND}"]`).first().click()
    const popover = page.locator('[data-item-view]:not([data-ghost] *)')
    await popover.getByRole('button', { name: /^Date and time/ }).click()
    await expect(popover.getByText(PASSED)).toHaveCount(0)
    await popover.getByLabel('Second Alert', { exact: true }).selectOption({ label: '1 day before' })
    // Screen readers announce it.
    await expect(
      popover.getByRole('status').filter({ hasText: /^1 day before has already passed/ }),
    ).toBeVisible()
  })

  test('another end does not say that an alert has passed', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-23T11:25:00Z'))
    await mockSupabase(page, createTables())
    await page.goto('/week/2026-12-23')
    await page.locator(`[data-entry^="${BAND}"]`).first().click()
    const popover = page.locator('[data-item-view]:not([data-ghost] *)')
    await popover.getByRole('button', { name: /^Date and time/ }).click()
    const change = async (name: string, time: string) => {
      await popover.getByLabel(name, { exact: true }).fill(time)
      await page.keyboard.press('Tab')
      await expect(popover.getByLabel(name, { exact: true })).toHaveValue(time)
    }
    await change('End time', '20:30')
    await expect(popover.getByText(PASSED)).toHaveCount(0)
    // Another start does.
    await change('Start time', '18:10')
    await expect(popover.getByText(PASSED)).toBeVisible()
  })
})
