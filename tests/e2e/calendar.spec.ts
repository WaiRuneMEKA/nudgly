import { expect, test, type Locator, type Page } from '@playwright/test'
import { createEmptyData, createSampleData } from './sampleData.ts'
import { mockSupabase, startSignedIn } from './supabase.ts'

test.use({
  viewport: { width: 402, height: 874 },
  hasTouch: true,
  timezoneId: 'Asia/Bangkok',
  // Requests that pass through a service worker do not reach the mock in WebKit.
  serviceWorkers: 'block',
})

test.beforeEach(async ({ context, page }) => {
  await startSignedIn(context)
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'))
})

async function open(page: Page, path = '/', tables = createSampleData()) {
  const requests = await mockSupabase(page, tables)
  await page.goto(path)
  return requests
}

async function chooseView(page: Page, name: string) {
  await page.getByRole('button', { name: /^View: / }).click()
  // Before a real click, Playwright can scroll the page that the menu is in.
  await page.getByRole('menuitemradio', { name, exact: true }).dispatchEvent('click')
}

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const month = (page: Page, name: string) => page.getByRole('group', { name, exact: true })
const day = (page: Page, name: string) => page.getByRole('main', { name })
const timeline = (page: Page) => page.getByRole('main', { name: 'Timeline' })
const isInView = async (page: Page, text: string) => {
  const box = await page.getByText(text, { exact: true }).first().boundingBox()
  const height = page.viewportSize()?.height ?? 0
  return box !== null && box.y > 0 && box.y + box.height < height
}

async function waitUntilStill(locator: Locator) {
  let previous: number | undefined
  await expect
    .poll(
      async () => {
        const y = (await locator.boundingBox())?.y
        const isStill = y !== undefined && y === previous
        previous = y
        return isStill
      },
      { intervals: [200] },
    )
    .toBe(true)
}

/** Moves like a finger that lets go: by a distance, after which the browser snaps. */
const scrollBy = (page: Page, selector: string, left: number, top: number) =>
  // Not in what is left of a page before, which still moves away
  page.locator(`${selector}:not([data-ghost], [data-ghost] *)`).evaluate(
    (element, distance) => {
      element.scrollBy({ ...distance, behavior: 'instant' })
    },
    { left, top },
  )

test.describe('month as a list', () => {
  test('shows today, and another day after a tap', async ({ page }) => {
    await open(page)
    const today = page.getByRole('button', {
      name: /^Wednesday, December 23, 2026/,
    })
    await expect(today).toHaveAttribute('aria-pressed', 'true')
    await expect(today).toHaveAttribute('aria-current', 'date')
    const rows = day(page, 'Wednesday, December 23').getByRole('listitem')
    await expect(rows).toHaveText([
      /Garden club.*all-day/,
      /Band practice.*18:15.*19:15/,
      /Essay.*23:30/,
    ])
    await expect(page.getByText('Secret plan')).toHaveCount(0)

    await page.getByRole('button', { name: 'Tuesday, December 8, 2026, 1 item' }).click()
    await expect(page).toHaveURL('/month/2026-12-08')
    // Its calendar is archived.
    await expect(day(page, 'Tuesday, December 8')).toContainText('Botany')
    await expect(today).toHaveAttribute('aria-pressed', 'false')

    await page.getByRole('button', { name: 'Friday, December 11, 2026' }).click()
    await expect(page.getByText('No Events')).toBeVisible()
    await page.reload()
    await expect(day(page, 'Friday, December 11')).toBeVisible()

    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect(today).toHaveAttribute('aria-pressed', 'true')
  })

  test('a swipe goes to the next month and Today comes back', async ({ page }) => {
    await open(page)
    await expect(title(page)).toHaveText('December')
    await scrollBy(page, '.snap-x', 402, 0)
    await expect(title(page)).toHaveText('January')
    await expect(page).toHaveURL('/month/2027-01-01')
    await expect(page.getByRole('link', { name: 'Year 2027' })).toBeVisible()
    await expect(day(page, 'Friday, January 1, 2027')).toContainText('A name that is much too long')

    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect(title(page)).toHaveText('December')
    await expect(day(page, 'Wednesday, December 23')).toBeVisible()
  })
})

for (const [view, content] of [
  ['Compact', /^Wednesday, December 23, 2026, 3 items$/],
  ['Stacked', /^Wednesday, December 23, 2026, 3 items$/],
  ['Details', /^Wednesday, December 23, 2026, 3 items: Garden club, Band practice, Essay$/],
] as const) {
  test(`month in the ${view} view`, async ({ page }) => {
    await open(page)
    await chooseView(page, view)
    await expect(page.getByRole('button', { name: `View: ${view}` })).toBeFocused()
    await expect(page.getByRole('link', { name: content })).toBeInViewport()

    // The title follows the months, and the choice is remembered.
    await month(page, 'January 2027').scrollIntoViewIfNeeded()
    await scrollBy(page, '.overflow-y-auto', 0, 700)
    await expect(title(page)).not.toHaveText('December')
    await expect(page).toHaveURL(/\/month\/2027-0\d-01/)
    const url = page.url()
    await page.reload()
    await expect(page.getByRole('button', { name: `View: ${view}` })).toBeVisible()
    await expect(page).toHaveURL(url)

    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect(title(page)).toHaveText('December')
    // The click would interrupt the scrolling, because Playwright scrolls to its target itself.
    await waitUntilStill(page.getByRole('link', { name: content }))
    // On the number, because the names of items open the items.
    await page.getByRole('link', { name: content }).click({ position: { x: 28, y: 12 } })
    await expect(page).toHaveURL('/day/2026-12-23')
    await page.goBack()
    await expect(title(page)).toHaveText('December')
  })
}

test('the view menu works with the keyboard', async ({ page }) => {
  await open(page)
  const button = page.getByRole('button', { name: /^View: / })
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitemradio', { name: 'List' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(button).toBeFocused()

  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitemradio', { name: 'Compact' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(button).toHaveAccessibleName('View: Compact')
})

test.describe('day', () => {
  test('opens near its first item and changes with a swipe', async ({ page }) => {
    await open(page, '/day/2026-12-14')
    await expect(title(page)).toHaveText('Monday — Dec 14, 2026')
    await expect(timeline(page).getByText('Choir')).toBeVisible()
    await expect.poll(() => isInView(page, 'Chemistry')).toBe(true)

    await scrollBy(page, 'main.snap-x', 349, 0)
    await expect(page).toHaveURL('/day/2026-12-15')
    await expect(title(page)).toHaveText('Tuesday — Dec 15, 2026')
    await expect(
      page.getByRole('group', { name: 'Week' }).getByRole('button', { name: /December 15/ }),
    ).toHaveAttribute('aria-pressed', 'true')

    // Up and down stays on the day.
    await scrollBy(page, 'main.snap-x', 0, -300)
    await page.waitForTimeout(400)
    await expect(page).toHaveURL('/day/2026-12-15')
    await page.getByRole('link', { name: 'December 2026' }).click()
    await expect(page).toHaveURL('/month/2026-12-15')
  })

  test('a swipe in the week strip keeps the weekday', async ({ page }) => {
    await open(page, '/day/2026-12-14')
    await scrollBy(page, '[aria-label="Week"]', 402, 0)
    await expect(page).toHaveURL('/day/2026-12-21')
    await page.getByRole('button', { name: 'Thursday, December 24, 2026' }).click()
    await expect(title(page)).toHaveText('Thursday — Dec 24, 2026')
  })

  test('today shows the current time, also after Today', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-23T14:05:00Z'))
    await open(page, '/day/2026-12-23')
    await expect(page.getByText('Now 21:05')).toBeInViewport()
    // The badge covers the label of this hour.
    await expect(timeline(page).getByText('22:00', { exact: true })).toHaveCount(1)
    await expect(timeline(page).getByText('21:00', { exact: true })).toHaveCount(0)

    await scrollBy(page, 'main.snap-x', 0, -2000)
    await expect(page.getByText('Now 21:05')).not.toBeInViewport()
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect(page.getByText('Now 21:05')).toBeInViewport()
  })

  test('overlapping items are next to each other', async ({ page }) => {
    await open(page, '/day/2026-12-29')
    const boxes = await Promise.all(
      ['Mock exam', 'Rowing', 'Origami'].map((name) =>
        timeline(page).getByRole('listitem').filter({ hasText: name }).boundingBox(),
      ),
    )
    const [first, second, third] = boxes.map((box) => box ?? { x: 0, width: 0 })
    if (!first || !second || !third) throw new Error('Missing items')
    expect(first.x + first.width).toBeLessThanOrEqual(second.x + 0.5)
    expect(second.x + second.width).toBeLessThanOrEqual(third.x + 0.5)
    expect(third.x + third.width).toBeLessThanOrEqual(402)
  })

  test('two days', async ({ page }) => {
    await open(page, '/day/2026-12-14')
    await chooseView(page, 'Multi Day')
    await expect(page.getByText('Mon — Dec 14')).toBeInViewport()
    await expect(page.getByText('Tue — Dec 15')).toBeInViewport()
    const strip = page.getByRole('group', { name: 'Week' })
    await expect(strip.locator('[aria-pressed=true]')).toHaveCount(2)
    await scrollBy(page, 'main.snap-x', 174, 0)
    await expect(page).toHaveURL('/day/2026-12-15')
  })

  test('agenda', async ({ page }) => {
    await open(page, '/day/2026-12-23')
    await chooseView(page, 'List')
    const heading = page.getByRole('heading', { name: 'Wednesday — Dec 23', exact: true })
    await expect(heading).toBeInViewport()
    await expect(page.getByRole('region', { name: /December 26/ })).toContainText('Garden club')

    await scrollBy(page, '.overflow-y-auto', 0, 1500)
    await expect(page).toHaveURL(/\/day\/2027-01-/)
    await expect(title(page)).toContainText('2027')
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect(heading).toBeInViewport()
    await expect(page).toHaveURL('/day/2026-12-23')
  })
})

test('a night event continues on the next day', async ({ page }) => {
  await open(page, '/month/2027-01-09')
  await expect(day(page, 'Saturday, January 9')).toContainText(/Night train.*ends.*6:30/)
})

test('year', async ({ page }) => {
  await open(page)
  await page.getByRole('link', { name: 'Year 2026' }).click()
  await expect(page).toHaveURL('/year/2026')
  const year = page.getByRole('region', { name: '2026' })
  await expect(year.getByRole('link')).toHaveCount(12)
  await expect(year.getByRole('link', { name: 'December 2026' })).toHaveAttribute(
    'aria-current',
    'date',
  )

  await scrollBy(page, '.overflow-y-auto', 0, 690)
  await expect(page).toHaveURL('/year/2027')
  // When Playwright cannot click at first, it scrolls before it tries again, wherever the month is. That
  // is far enough to change the year.
  await page.getByRole('link', { name: 'March 2027' }).click({ scroll: 'none' })
  await expect(page).toHaveURL('/month/2027-03-01')
  await expect(title(page)).toHaveText('March')
  await page.goBack()
  await expect(page).toHaveURL('/year/2027')
  await expect(page.getByRole('region', { name: '2027' })).toBeInViewport({
    ratio: 0.8,
  })
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(year).toBeInViewport({ ratio: 0.8 })
})

for (const path of ['/month/2026-02-30', '/day/tomorrow', '/day/1899-12-31', '/year/26']) {
  test(`${path} is not a page`, async ({ page }) => {
    await open(page, path)
    await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible()
  })
}

test.describe('completing a task', () => {
  test('shows at once and is saved', async ({ page }) => {
    const requests = await open(page)
    const essay = page.getByRole('checkbox', { name: 'Completed: Essay' })
    await essay.click()
    await expect(essay).toBeChecked()
    await expect
      .poll(() => requests.includes('POST /rest/v1/rpc/set_occurrence_completed'))
      .toBe(true)
    await page.reload()
    await expect(essay).toBeChecked()
  })

  test('goes back when saving fails', async ({ page }) => {
    await open(page)
    let answer: () => void = () => undefined
    const isAnswered = new Promise<void>((resolve) => {
      answer = resolve
    })
    await page.route('**/rpc/set_occurrence_completed', async (route) => {
      await isAnswered
      await route.fulfill({
        status: 403,
        json: { code: '42501', message: 'no' },
        headers: { 'access-control-allow-origin': '*' },
      })
    })
    const essay = page.getByRole('checkbox', { name: 'Completed: Essay' })
    await essay.click()
    await expect(essay).toBeChecked()
    answer()
    await expect(essay).not.toBeChecked()
    await expect(page.getByText('The change could not be saved.')).toBeVisible()
    await page.getByRole('button', { name: 'OK' }).click()
    await expect(page.getByText('The change could not be saved.')).toHaveCount(0)
  })
})

test('a failed load says so instead of showing an empty day', async ({ page }) => {
  await mockSupabase(page)
  let isOffline = true
  await page.route('**/rest/v1/items*', (route) =>
    isOffline ? route.abort('internetdisconnected') : route.fallback(),
  )
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { get: () => false })
  })
  await page.goto('/')
  await expect(page.getByText('The calendar could not be loaded.')).toBeVisible()
  await expect(page.getByText('No Events')).toHaveCount(0)

  isOffline = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByText('Band practice')).toBeVisible()
  await expect(page.getByText('The calendar could not be loaded.')).toHaveCount(0)
})

test('a new user gets the default calendars once', async ({ page }) => {
  const requests = await open(page, '/', createEmptyData())
  await expect(page.getByText('No Events')).toBeVisible()
  await expect
    .poll(() => requests.filter((request) => request.includes('bootstrap_user')).length)
    .toBe(1)
  await page.waitForTimeout(300)
  expect(requests.filter((request) => request.includes('bootstrap_user'))).toHaveLength(1)
})

test.describe('on its side', () => {
  test.use({ viewport: { width: 874, height: 402 }, isMobile: true })

  for (const path of ['/', '/day/2026-12-23', '/year/2026']) {
    test(`week at ${path}`, async ({ page }) => {
      await open(page, path)
      await expect(timeline(page).getByText('Now 12:00')).toBeInViewport()
      const day = page.getByRole('group', {
        name: 'Wednesday, December 23, 2026',
      })
      await expect(day).toBeInViewport()
      await expect(day).toContainText('Band practice')
      await expect(page.getByRole('navigation')).toHaveCount(0)

      // Far enough that today and December are gone.
      await scrollBy(page, 'main.snap-x', 142 * 14, 0)
      const button = page.getByRole('button', { name: 'January, go to today' })
      await expect(button).toBeVisible()
      await expect(day).not.toBeInViewport()
      await page.waitForTimeout(300)
      await button.click()
      await expect(day).toBeInViewport()
      await expect(page.getByText('Now 12:00')).toBeInViewport()
    })
  }

  test('turning the phone keeps the day', async ({ page }) => {
    await open(page, '/day/2026-12-14')
    await expect(page.getByRole('group', { name: 'Monday, December 14, 2026' })).toBeInViewport()
    await page.setViewportSize({ width: 402, height: 874 })
    await expect(title(page)).toHaveText('Monday — Dec 14, 2026')
  })
})
