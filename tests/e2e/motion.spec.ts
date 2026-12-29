import { expect, test, type Locator, type Page } from '@playwright/test'
import { holdTimers } from './heldTimers.ts'
import { createSampleData } from './sampleData.ts'
import { mockSupabase, startSignedIn, SUPABASE_URL } from './supabase.ts'
import { chooseTime, expectTime, getColumn, turnByHand } from './timeWheel.ts'

/** How long a scene of springs lasts, see src/lib/motion.ts */
const SCENE_MS = 620

test.use({
  viewport: { width: 402, height: 874 },
  hasTouch: true,
  timezoneId: 'Asia/Bangkok',
  // Requests that pass through a service worker do not reach the mock in WebKit.
  serviceWorkers: 'block',
})

test.beforeEach(async ({ context, page }) => {
  await startSignedIn(context)
  await page.clock.setFixedTime(new Date('2026-12-23T05:20:00Z'))
})

async function open(page: Page, path: string) {
  const tables = createSampleData()
  await mockSupabase(page, tables)
  await page.goto(path)
  return tables
}

const sheet = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const link = (page: Page, name: string | RegExp) => page.getByRole('link', { name })
const month = (page: Page, name: string) => page.getByRole('group', { name, exact: true })
const timeline = (page: Page) => page.getByRole('main', { name: 'Timeline' })

async function chooseView(page: Page, name: string) {
  await page.getByRole('button', { name: /^View: / }).click()
  // Before a real click, Playwright can scroll the page that the menu is in.
  await page.getByRole('menuitemradio', { name, exact: true }).dispatchEvent('click')
}

/** Nothing moves any more, and nothing of a page before is left. */
async function expectRest(page: Page, layerCount: number) {
  await expect(page.locator('[data-ghost]')).toHaveCount(0)
  await expect(page.locator('[data-layer]')).toHaveCount(layerCount)
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
  const top = page.locator('[data-layer]').last()
  await expect(top).toHaveCSS('visibility', 'visible')
  await expect(top).toHaveCSS('opacity', '1')
  await expect(top).toHaveCSS('transform', 'none')
}

/** A finger that goes down by a distance, one step in each frame. */
const drag = (target: Locator, distance: number, end = 'touchend') =>
  target.evaluate(
    async (element, { distance, end }) => {
      const box = element.getBoundingClientRect()
      const send = (type: string, y: number) => {
        const event = new Event(type, { bubbles: true, cancelable: true })
        const touches = type.startsWith('touchm') || type === 'touchstart'
        const point = { clientX: box.left + 40, clientY: box.top + 10 + y }
        Object.assign(event, { touches: touches ? [point] : [] })
        element.dispatchEvent(event)
      }
      send('touchstart', 0)
      for (let step = 1; step <= 12; step++) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        send('touchmove', (distance * step) / 12)
      }
      if (end) send(end, distance)
    },
    { distance, end },
  )

test.describe('the time wheel', () => {
  test('a task at 23:59', async ({ page }) => {
    const tables = await open(page, '/new?date=2026-12-23')
    await sheet(page, 'New Event').getByLabel('Title').fill('Essay plan')
    await sheet(page, 'New Event')
      .getByRole('combobox', { name: 'Calendar' })
      .selectOption({ label: 'Homework' })
    const form = sheet(page, 'New Task')
    const date = form.getByRole('switch', { name: 'Date' })
    if ((await date.getAttribute('aria-checked')) !== 'true') await date.click()
    const time = form.getByRole('switch', { name: 'Time' })
    if ((await time.getAttribute('aria-checked')) !== 'true') await time.click()
    const name = await form.getByRole('button', { name: /: \d\d:\d\d$/ }).getAttribute('aria-label')
    await chooseTime(form, name?.replace(/: \d\d:\d\d$/, '') ?? '', '23:59')
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form).toHaveCount(0)
    expect(tables.items.at(-1)).toMatchObject({
      kind: 'task',
      start_at: '2026-12-23T16:59:00.000Z',
    })
  })

  test('an event at 9:35, with keys and in steps of five', async ({ page }) => {
    const tables = await open(page, '/new?date=2026-12-23')
    const form = sheet(page, 'New Event')
    await form.getByLabel('Title').fill('Picnic')
    await chooseTime(form, 'Starts, time', '09:35')
    await expectTime(form, 'Ends, time', '10:35')

    const hours = getColumn(form, 'Starts, time', 'Hours')
    const minutes = getColumn(form, 'Starts, time', 'Minutes')
    await minutes.press('ArrowUp')
    await expect(minutes).toHaveAttribute('aria-valuenow', '40')
    await minutes.press('PageUp')
    await expect(minutes).toHaveAttribute('aria-valuenow', '55')
    await minutes.press('ArrowUp')
    await expect(minutes).toHaveAttribute('aria-valuenow', '0')
    await minutes.press('End')
    await expect(minutes).toHaveAttribute('aria-valuenow', '55')
    await hours.press('Home')
    await hours.press('ArrowDown')
    await expectTime(form, 'Starts, time', '23:55')
    await chooseTime(form, 'Starts, time', '09:35')

    // One picker at a time
    await form.getByRole('button', { name: /^Ends: / }).click()
    await expect(form.getByRole('spinbutton')).toHaveCount(0)
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form).toHaveCount(0)
    expect(tables.items.at(-1)).toMatchObject({
      start_at: '2026-12-23T02:35:00.000Z',
      end_at: '2026-12-23T03:35:00.000Z',
    })
  })

  test('odd minutes stay as they are', async ({ page }) => {
    const tables = createSampleData()
    const item = tables.items.find(({ title }) => title === 'Mock exam')
    if (!item) throw new Error('No such item')
    item.start_at = '2026-12-29T09:07:00+07:00'
    await mockSupabase(page, tables)
    await page.goto(`/items/${item.id}/edit`)
    const form = sheet(page, 'Edit Event')
    await form.getByRole('button', { name: /^Starts, time/ }).click()
    const minutes = getColumn(form, 'Starts, time', 'Minutes')
    await expect(minutes).toHaveAttribute('aria-valuemax', '59')
    await expectRest(page, 2)
    await expectTime(form, 'Starts, time', '09:07')
    // Steps of five would have to round it.
    await minutes.dblclick()
    await expect(minutes).toHaveAttribute('aria-valuemax', '59')
    await expectTime(form, 'Starts, time', '09:07')
    await form.getByLabel('Title').fill('Final exam')
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(form).toHaveCount(0)
    const saved = tables.items.find(({ id }) => id === item.id)
    expect(Date.parse(saved?.start_at ?? '')).toBe(Date.parse('2026-12-29T02:07:00Z'))
  })

  test('scrolling turns it over midnight, and leaves the sheet in its place', async ({ page }) => {
    await open(page, '/new?date=2026-12-23')
    const form = sheet(page, 'New Event')
    await chooseTime(form, 'Starts, time', '23:00')
    await expectRest(page, 2)
    const top = await form.locator('main').evaluate((element) => element.scrollTop)
    const hours = getColumn(form, 'Starts, time', 'Hours')
    const getRow = () => hours.evaluate((element) => element.scrollTop / 32)
    // At rest, in the middle of the 600 rows. Row 312 is midnight.
    await expect.poll(getRow).toBe(311)
    await turnByHand(hours, 2)
    // The same number, closer to the middle
    await expect.poll(getRow).toBe(289)
    await expectTime(form, 'Starts, time', '01:00')
    await expectTime(form, 'Ends, time', '02:00')
    // The hours go around within the day.
    await expect(form.getByRole('button', { name: 'Starts: Dec 23, 2026' })).toBeVisible()
    await expect(form.getByRole('button', { name: 'Ends: Dec 23, 2026' })).toBeVisible()

    // A double tap changes to single minutes.
    const minutes = getColumn(form, 'Starts, time', 'Minutes')
    await expect(minutes).toHaveAttribute('aria-valuemax', '55')
    await minutes.dblclick()
    await expect(minutes).toHaveAttribute('aria-valuemax', '59')
    await expectTime(form, 'Starts, time', '01:00')

    // Where a real wheel event ends is up to the browser.
    await hours.hover()
    await page.mouse.wheel(0, 64)
    await expect(hours).not.toHaveAttribute('aria-valuenow', '1')
    expect(await form.locator('main').evaluate((element) => element.scrollTop)).toBe(top)
  })

  for (const label of ['Starts, time', 'Alert on, time']) {
    test(`stops when the form is saved: ${label}`, async ({ page }) => {
      const tables = await open(page, '/new?date=2026-12-23')
      const form = sheet(page, 'New Event')
      await form.getByLabel('Title').fill('Picnic')
      if (label.startsWith('Alert')) {
        await form
          .getByRole('combobox', { name: 'Alert', exact: true })
          .selectOption({ label: 'On date and time' })
      }
      await chooseTime(form, label, '08:00')
      await expectRest(page, 2)

      const sent: { start_at: string; reminders: { remind_at: string | null }[] }[] = []
      let answer: () => void = () => undefined
      const isAnswered = new Promise<void>((resolve) => {
        answer = resolve
      })
      await page.route(`${SUPABASE_URL}/rest/v1/rpc/save_item`, async (route) => {
        sent.push((route.request().postDataJSON() as { payload: (typeof sent)[number] }).payload)
        await isAnswered
        await route.abort()
      })
      const getSent = (index: number) => {
        const { start_at = '', reminders = [] } = sent[index] ?? {}
        const time = label.startsWith('Alert')
          ? (reminders.find(({ remind_at }) => remind_at !== null)?.remind_at ?? '')
          : start_at
        return new Date(Date.parse(time) + 7 * 3_600_000).toISOString().slice(11, 16)
      }

      // It still turns when Add is tapped, and would go on for a while.
      await getColumn(form, label, 'Hours').evaluate(async (element) => {
        const add = [...document.querySelectorAll('button')].find(
          ({ textContent }) => textContent === 'Add',
        )
        element.dispatchEvent(new WheelEvent('wheel'))
        for (let count = 0; count < 40; count++) {
          element.scrollBy({ top: 32, behavior: 'instant' })
          await new Promise(requestAnimationFrame)
          if (count === 10) add?.click()
        }
      })
      await expect.poll(() => sent.length).toBe(1)
      expect(getSent(0)).not.toBe('08:00')
      await expectTime(form, label, getSent(0))
      answer()
      await expect(form.getByRole('alert')).toContainText('Check your connection')
      await expectTime(form, label, getSent(0))

      // It works again.
      await chooseTime(form, label, '09:35')
      await turnByHand(getColumn(form, label, 'Hours'), 1)
      await expectTime(form, label, '10:35')
      await page.unroute(`${SUPABASE_URL}/rest/v1/rpc/save_item`)
      const count = tables.items.length
      await form.getByRole('button', { name: 'Add' }).click()
      await expect(form).toHaveCount(0)
      expect(tables.items.length).toBe(count + 1)
      const time = label.startsWith('Alert')
        ? (tables.reminders as { remind_at?: string | null }[]).find(({ remind_at }) => remind_at)
            ?.remind_at
        : tables.items.at(-1)?.start_at
      expect(Date.parse(time ?? '')).toBe(Date.parse('2026-12-23T10:35:00+07:00'))
    })
  }

  test('shows the stored minutes again when Settings cannot save', async ({ page }) => {
    const tables = createSampleData()
    const settings = tables.user_settings[0] as { all_day_alert_time: string }
    settings.all_day_alert_time = '08:40:00'
    await mockSupabase(page, tables)
    await page.goto('/settings')
    const form = sheet(page, 'Settings')
    await form.getByRole('button', { name: 'All-Day Alert Time: 08:40' }).click()
    const minutes = getColumn(form, 'All-Day Alert Time', 'Minutes')
    await expect(minutes).toHaveAttribute('aria-valuemax', '55')
    // Meanwhile another device has chosen a time that is not one of the steps.
    settings.all_day_alert_time = '08:37:00'
    await page.route(`${SUPABASE_URL}/rest/v1/user_settings*`, (route) =>
      route.request().method() === 'PATCH' ? route.abort() : route.fallback(),
    )
    await minutes.press('ArrowDown')
    await expectTime(form, 'All-Day Alert Time', '08:35')
    await expect(form.getByText('The time could not be saved.')).toBeVisible()
    await expectTime(form, 'All-Day Alert Time', '08:37')
    await expect(minutes).toHaveAttribute('aria-valuemax', '59')
  })

  test('keeps a turn that the browser has not told about yet', async ({ page }) => {
    // How long the wheel waits until it counts as at rest
    await holdTimers(page, 150)
    await open(page, '/new?date=2026-12-23')
    const form = sheet(page, 'New Event')
    await chooseTime(form, 'Starts, time', '13:00')
    await expectRest(page, 2)
    await page.evaluate(() => window.fireHeldTimers())
    const hours = getColumn(form, 'Starts, time', 'Hours')
    await turnByHand(hours, 1)
    await expectTime(form, 'Starts, time', '14:00')
    const fired = await hours.evaluate((element) => {
      element.dispatchEvent(new WheelEvent('wheel'))
      element.scrollBy({ top: 3 * 32, behavior: 'instant' })
      return window.fireHeldTimers()
    })
    expect(fired).toBeGreaterThan(0)
    await expectTime(form, 'Starts, time', '17:00')
    await page.evaluate(() => window.fireHeldTimers())
    await expectTime(form, 'Starts, time', '17:00')
  })

  test('the end of one turn does not end the next one', async ({ page }) => {
    await holdTimers(page, 150)
    await open(page, '/new?date=2026-12-23')
    const form = sheet(page, 'New Event')
    await chooseTime(form, 'Starts, time', '13:10')
    await expectRest(page, 2)
    const minutes = getColumn(form, 'Starts, time', 'Minutes')
    // The wheel stands still, but does not count as at rest yet, when the next key comes.
    const cancelled = await minutes.evaluate((element) => {
      const last = window.getHeldTimers()
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }))
      return last.length - window.fireHeldTimers(last)
    })
    expect(cancelled).toBe(1)
    await expectTime(form, 'Starts, time', '13:25')
    await expectRest(page, 2)
    await page.evaluate(() => window.fireHeldTimers())
    await expectTime(form, 'Starts, time', '13:25')
  })

  test('no key scrolls it', async ({ page }) => {
    await open(page, '/new?date=2026-12-23')
    const form = sheet(page, 'New Event')
    await chooseTime(form, 'Starts, time', '09:35')
    const hours = getColumn(form, 'Starts, time', 'Hours')
    // The browser scrolls after keys that nobody has handled.
    const scrolling = await hours.evaluate((element) =>
      [' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].filter((key) =>
        element.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        ),
      ),
    )
    expect(scrolling).toEqual([])
    await chooseTime(form, 'Starts, time', '09:35')
    await hours.press('Space')
    await hours.press('Shift+Space')
    await hours.press('ArrowUp')
    await expectTime(form, 'Starts, time', '10:35')
    await hours.press('PageUp')
    await expectTime(form, 'Starts, time', '16:35')
    await hours.press('PageDown')
    await expectTime(form, 'Starts, time', '10:35')
    await hours.press('End')
    await expectTime(form, 'Starts, time', '23:35')
    await hours.press('Home')
    await expectTime(form, 'Starts, time', '00:35')
  })

  test.describe('in New York', () => {
    test.use({ timezoneId: 'America/New_York' })

    test('goes past the hour that is left out when the clocks go forward', async ({ page }) => {
      await open(page, '/new?date=2027-03-14')
      const form = sheet(page, 'New Event')
      await form
        .getByRole('combobox', { name: 'Alert', exact: true })
        .selectOption({ label: 'On date and time' })
      await chooseTime(form, 'Alert on, time', '01:30')
      const hours = getColumn(form, 'Alert on, time', 'Hours')
      await hours.press('ArrowUp')
      await expectTime(form, 'Alert on, time', '03:30')
      await hours.press('ArrowUp')
      await expectTime(form, 'Alert on, time', '04:30')
      await hours.press('ArrowDown')
      await expectTime(form, 'Alert on, time', '03:30')
      await hours.press('ArrowDown')
      await expectTime(form, 'Alert on, time', '01:30')

      // Turned by hand onto the hour that does not exist, from both sides
      const getRow = () => hours.evaluate((element) => element.scrollTop / 32)
      await expect.poll(getRow).toBe(289)
      await turnByHand(hours, 1)
      await expect.poll(getRow).toBe(291)
      await expectTime(form, 'Alert on, time', '03:30')
      await turnByHand(hours, -1)
      await expect.poll(getRow).toBe(291)
      await expectTime(form, 'Alert on, time', '03:30')
      await turnByHand(hours, -2)
      await expectTime(form, 'Alert on, time', '01:30')
    })
  })
})

test('a picker at the bottom comes into view', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await open(page, '/new?date=2026-12-23')
  const form = sheet(page, 'New Event')
  const button = form.getByRole('button', { name: /^Ends, time/ })
  // The row is just above the bottom of the screen.
  await button.evaluate((element) => {
    element.scrollIntoView({ block: 'end', behavior: 'instant' })
  })
  await button.click()
  await expect(form.getByRole('group', { name: 'Ends, time, wheel' })).toBeInViewport({
    ratio: 0.99,
  })
})

test.describe('pulling a sheet down', () => {
  test('closes it, or lets it go back up', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await link(page, 'Calendars').click()
    const calendars = sheet(page, 'Calendars')
    await expectRest(page, 2)
    const header = calendars.locator('header')

    await drag(header, 60, 'touchcancel')
    await expectRest(page, 2)
    await expect(calendars).toBeVisible()

    await drag(header, 600)
    await expect(calendars).toHaveCount(0)
    await expect(page).toHaveURL('/month/2026-12-23')
    await expectRest(page, 1)
  })

  test('asks when there are changes', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await link(page, 'Add').click()
    const form = sheet(page, 'New Event')
    await form.getByLabel('Title').fill('Picnic')
    await expectRest(page, 2)
    await drag(form.locator('header'), 600)
    const question = page.getByRole('dialog', { name: /^Are you sure/ })
    await expect(question).toBeVisible()
    await question.getByRole('button').last().click()
    await expect(question).toHaveCount(0)
    await expectRest(page, 2)
    await expect(form.getByLabel('Title')).toHaveValue('Picnic')
  })

  test('scrolls its content first', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await link(page, 'Add').click()
    const form = sheet(page, 'New Event')
    await expectRest(page, 2)
    await form.locator('main').evaluate((element) => {
      element.scrollTo({ top: 100, behavior: 'instant' })
    })
    await drag(form.getByRole('switch', { name: 'All-day' }), 600)
    await expectRest(page, 2)
    await expect(form).toBeVisible()
  })
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`transitions, motion: ${reducedMotion}`, () => {
    test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion }))

    test('between the year, the month and the day', async ({ page }) => {
      await open(page, '/month/2026-12-23')
      await expect(link(page, 'Year 2026')).toBeVisible()
      for (const view of ['Compact', 'Stacked', 'Details', 'List']) {
        await chooseView(page, view)
        await expect(page.getByRole('button', { name: `View: ${view}` })).toBeVisible()
        await expect(month(page, 'December 2026')).toBeInViewport()
        await expectRest(page, 1)

        await link(page, 'Year 2026').click()
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Year 2026')
        await expectRest(page, 1)
        await link(page, 'December 2026').click()
        await expect(month(page, 'December 2026')).toBeInViewport()
        await expectRest(page, 1)
      }
      await chooseView(page, 'Compact')
      await link(page, /^Wednesday, December 23/).click()
      await expect(timeline(page)).toBeVisible()
      await expectRest(page, 1)
      await link(page, 'December 2026').click()
      await expect(month(page, 'December 2026')).toBeInViewport()
      await expectRest(page, 1)
    })

    test('of pages and sheets', async ({ page }) => {
      await open(page, '/day/2026-12-14')
      await timeline(page)
        .getByRole('link', { name: /Chemistry/ })
        .click()
      await expect(page.getByRole('heading', { name: 'Event Details' })).toBeVisible()
      await expectRest(page, 2)
      await link(page, 'Edit').click()
      await expect(sheet(page, 'Edit Event')).toBeVisible()
      await expectRest(page, 3)
      await page.getByRole('button', { name: 'Cancel' }).click()
      await expectRest(page, 2)
      // The way back has the name of the day.
      await page.getByRole('button', { name: 'Dec 14' }).click()
      await expect(timeline(page)).toBeVisible()
      await expectRest(page, 1)
      await link(page, 'Search').click()
      await expect(page.getByRole('searchbox')).toBeFocused()
      await expectRest(page, 2)
      await page.getByRole('button', { name: 'Cancel' }).click()
      await expectRest(page, 1)
    })

    test('that are interrupted', async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem('nudgly-month-view', 'compact')
      })
      await open(page, '/month/2026-12-23')
      await expect(month(page, 'December 2026')).toBeInViewport()
      // All of it in a moment, without waiting for anything to end
      await page.evaluate(async () => {
        const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
        const click = (selector: string) => {
          const all = document.querySelectorAll<HTMLElement>(selector)
          ;[...all].find((element) => !element.closest('[data-ghost]'))?.click()
        }
        click('a[href="/year/2026"]')
        for (let count = 0; count < 4; count++) await frame()
        click('a[href="/month/2026-12-23"]')
        for (let count = 0; count < 4; count++) await frame()
        click('a[href="/day/2026-12-23"]')
        click('a[href="/day/2026-12-23"]')
      })
      await expect(page).toHaveURL('/day/2026-12-23')
      await expect(timeline(page)).toBeVisible()
      await expectRest(page, 1)

      // Closed while it still opens
      await link(page, 'Calendars').click()
      await page.goBack()
      await expect(page).toHaveURL('/day/2026-12-23')
      await expectRest(page, 1)
      await link(page, 'Calendars').click()
      await page.getByRole('button', { name: 'Done' }).dblclick()
      await expect(page).toHaveURL('/day/2026-12-23')
      await expectRest(page, 1)
    })
  })
}

test('an item loses its color when its page closes while another still does', async ({ page }) => {
  // What closes stays until then.
  await holdTimers(page, SCENE_MS)
  await open(page, '/day/2026-12-14')
  await timeline(page)
    .getByRole('link', { name: /Chemistry/ })
    .click()
  await expect(page.locator('[data-opened]')).toHaveCount(1)
  await link(page, 'Edit').click()
  await expect(sheet(page, 'Edit Event')).toBeVisible()
  // A click on something that still moves can miss it.
  await expect(sheet(page, 'Edit Event')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('[data-layer]:not([data-ghost])')).toHaveCount(2)
  await expect(page.locator('[data-layer][data-ghost]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Dec 14' }).dispatchEvent('click')
  await expect(page.locator('[data-layer]:not([data-ghost])')).toHaveCount(1)
  await page.evaluate(() => window.fireHeldTimers())
  await expect(page.locator('[data-ghost]')).toHaveCount(0)
  await expect(page.locator('[data-opened]')).toHaveCount(0)
})

test('only the swipe itself has no motion of ours', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('nudgly-month-view', 'compact')
    // As Safari says after a swipe from the edge
    Object.defineProperty(PopStateEvent.prototype, 'hasUAVisualTransition', { get: () => true })
  })
  await holdTimers(page, SCENE_MS)
  await open(page, '/month/2026-12-23')
  await link(page, /^Wednesday, December 23/).click()
  await expect(timeline(page)).toBeVisible()
  await expect(page.locator('[data-ghost]')).not.toHaveCount(0)
  await page.evaluate(() => window.fireHeldTimers())
  await page.goBack()
  await expect(month(page, 'December 2026')).toBeInViewport()
  await expect(page.locator('[data-ghost]')).toHaveCount(0)
  await chooseView(page, 'Stacked')
  await expect(page.getByRole('button', { name: 'View: Stacked' })).toBeVisible()
  await expect(
    page.locator('[data-part=marks][data-ghost], [data-ghost] [data-part=marks]'),
  ).not.toHaveCount(0)
})

test('turning the phone during a transition, and loading the page again', async ({ page }) => {
  await open(page, '/day/2026-12-23')
  await expect(timeline(page)).toBeVisible()
  await link(page, 'December 2026').click()
  await page.setViewportSize({ width: 874, height: 402 })
  await expectRest(page, 1)
  await page.setViewportSize({ width: 402, height: 874 })
  await expect(month(page, 'December 2026')).toBeInViewport()
  await expectRest(page, 1)
  await link(page, 'Add').click()
  await page.reload()
  await expect(sheet(page, 'New Event')).toBeVisible()
  await expectRest(page, 2)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(month(page, 'December 2026')).toBeInViewport()
  await expectRest(page, 1)
})

/** The share of the pixels that clearly differ between two pictures */
const compare = (page: Page, pictures: Buffer[]) =>
  page.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async (bytes) => {
          const image = await createImageBitmap(new Blob([new Uint8Array(bytes)]))
          const context = new OffscreenCanvas(image.width, image.height).getContext('2d')
          context?.drawImage(image, 0, 0)
          return context?.getImageData(0, 0, image.width, image.height).data
        }),
      )
      if (!a || a.length !== b?.length) throw new Error('No pictures of the same size')
      let count = 0
      for (let at = 0; at < a.length; at += 4) {
        if ([0, 1, 2].some((color) => Math.abs((a[at + color] ?? 0) - (b[at + color] ?? 0)) > 60)) {
          count++
        }
      }
      return count / (a.length / 4)
    },
    pictures.map((picture) => [...picture]),
  )

test('another style of the month starts from what was there, without the new one behind it', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('nudgly-month-view', 'compact')
  })
  await holdTimers(page, SCENE_MS)
  await open(page, '/month/2026-12-23')
  await expect(link(page, /^Wednesday, December 23, 2026, \d+ items$/)).toBeVisible()
  // Every scene stays at its first frame.
  await page.evaluate(() => {
    Animation.prototype.play = () => undefined
  })
  // Below the menu and above the bar
  const clip = { x: 0, y: 260, width: 402, height: 530 }
  for (const view of ['Stacked', 'Details', 'List', 'Details', 'Compact']) {
    const before = await page.screenshot({ clip })
    await chooseView(page, view)
    await expect(page.getByRole('button', { name: `View: ${view}` })).toBeVisible()
    await expect(page.locator('[data-ghost][data-row]')).not.toHaveCount(0)
    // The picture can be too late for a short animation that starts again.
    for (const list of await page.locator('[data-ghost][data-part=list]').all()) {
      await expect(list).toHaveCSS('animation-name', 'none')
    }
    await page.waitForTimeout(100)
    const first = await page.screenshot({ clip })
    await page.evaluate(() => window.fireHeldTimers())
    await expect(page.locator('[data-ghost]')).toHaveCount(0)
    const last = await page.screenshot({ clip })
    expect(await compare(page, [before, last]), `${view} is different`).toBeGreaterThan(0.01)
    expect(await compare(page, [before, first]), `the start of ${view}`).toBeLessThan(0.002)
  }
})
