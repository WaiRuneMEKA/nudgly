import { expect, test, type Locator, type Page } from '@playwright/test'
import { createSampleData, type ItemRow, type Tables } from './sampleData.ts'
import { mockSupabase, startSignedIn, SUPABASE_URL } from './supabase.ts'

test.use({
  viewport: { width: 1440, height: 903 },
  timezoneId: 'Asia/Bangkok',
  // Requests that pass through a service worker do not reach the mock in WebKit.
  serviceWorkers: 'block',
})

test.beforeEach(async ({ context, page }) => {
  await startSignedIn(context)
  await page.clock.setFixedTime(new Date('2026-12-23T05:20:00Z'))
})

/** The tables change like the database does. */
async function open(page: Page, path = '/', change?: (tables: Tables) => void) {
  const tables = createSampleData()
  change?.(tables)
  const requests = await mockSupabase(page, tables)
  await page.goto(path)
  // Items are hidden until they have their place.
  await expect(page.locator('[data-entry]').first()).toBeVisible()
  return { tables, requests }
}

const getId = (number: number) => `20000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const getItem = (tables: Tables, number: number) => {
  const item = tables.items.find(({ id }) => id === getId(number))
  if (!item) throw new Error('No item')
  return item
}
/** An item in the calendar, also where it is only a copy that is dragged. */
const entry = (page: Page, number: number) => page.locator(`[data-entry^="${getId(number)}"]`)
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
/** In a week there are three: the name, the whole day and the hours. */
const cell = (page: Page, date: string) => page.getByRole('main').locator(`[data-date="${date}"]`)
const wholeDay = (page: Page, date: string) => cell(page, date).nth(1)
const instant = (text: string) => new Date(text).toISOString()
const HOUR_PX = 60

async function getBox(target: Locator) {
  const box = await target.boundingBox()
  if (!box) throw new Error('Not visible')
  return box
}

/** Presses there and moves, but does not let go. */
async function press(page: Page, from: { x: number; y: number }, by: { x?: number; y?: number }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  const { x = 0, y = 0 } = by
  await page.mouse.move(from.x + x / 2, from.y + y / 2, { steps: 5 })
  await page.mouse.move(from.x + x, from.y + y, { steps: 5 })
}
async function drag(page: Page, from: { x: number; y: number }, by: { x?: number; y?: number }) {
  await press(page, from, by)
  await page.mouse.up()
}
async function getCenter(target: Locator) {
  const { x, y, width, height } = await getBox(target)
  return { x: x + width / 2, y: y + height / 2 }
}
/** The width of one day */
const getDayWidth = async (page: Page, date: string) =>
  (await getBox(cell(page, date).first())).width

const answer = (page: Page, status: number, json: object) =>
  page.route(`${SUPABASE_URL}/rest/v1/rpc/save_item`, (route) =>
    route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } }),
  )

/** The spoken form of the times in a block. */
const time = (page: Page, number: number, text: RegExp) =>
  expect(entry(page, number).first()).toContainText(text)

test.describe('views', () => {
  test('the month has six weeks of the same height and every kind of item', async ({ page }) => {
    await open(page)
    await expect(heading(page)).toHaveText('December 2026')
    // More weeks are drawn above and below, for the scrolling.
    const getHeights = () =>
      page.getByRole('main').evaluate((main) => {
        const { top, bottom } = main.querySelector('[data-scroller]')?.getBoundingClientRect() ?? {}
        if (top === undefined || bottom === undefined) return []
        return [...main.querySelectorAll('[data-date]')]
          .map((day) => day.getBoundingClientRect())
          .filter((day) => day.bottom > top + 2 && day.top < bottom - 2)
          .map(({ height }) => height)
      })
    await expect.poll(async () => (await getHeights()).length).toBe(42)
    const heights = await getHeights()
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1.5)
    expect(Math.min(...heights)).toBeGreaterThan(120)
    await expect(cell(page, '2026-12-01')).toContainText('Dec 1')
    await expect(cell(page, '2027-01-01')).toContainText('Jan 1')

    await expect(entry(page, 2)).toHaveText('Botany09:15')
    const countVisible = () =>
      entry(page, 1).evaluateAll((all) => {
        const area = document.querySelector('main [data-scroller]')?.getBoundingClientRect()
        return all.filter((element) => {
          const { top, bottom } = element.getBoundingClientRect()
          return area !== undefined && top >= area.top && bottom <= area.bottom
        }).length
      })
    expect(await countVisible()).toBe(12)
    await expect(entry(page, 15)).toHaveCount(0)
    await expect(entry(page, 4)).toHaveText('Choir')
  })

  test('changing the view keeps the day, and "/" opens the last view', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    const view = page.getByRole('group', { name: 'View' })
    await view.getByRole('button', { name: 'Week' }).click()
    await expect(page).toHaveURL('/week/2026-12-29')
    await expect(page.getByRole('main')).toContainText(/Tue\s*29/)
    await view.getByRole('button', { name: 'Day' }).click()
    await expect(page).toHaveURL('/day/2026-12-29')
    await expect(heading(page)).toHaveText('December 29, 2026')
    await expect(page.getByRole('complementary', { name: 'Day' })).toContainText(
      'No Event Selected',
    )
    await view.getByRole('button', { name: 'Year' }).click()
    await expect(page).toHaveURL('/year/2026')
    await page.getByRole('main').getByRole('button', { name: 'May', exact: true }).click()
    await expect(page).toHaveURL('/month/2026-05-01')
    await page.goBack()
    await page
      .getByRole('region', { name: 'May' })
      .getByRole('button', { name: 'Tuesday, May 5, 2026' })
      .click()
    await expect(page).toHaveURL('/day/2026-05-05')
    await view.getByRole('button', { name: 'Week' }).click()
    await expect(page).toHaveURL('/week/2026-05-05')
    await expect(page.getByRole('button', { name: 'Next week' })).toBeVisible()

    await page.goto('/')
    await expect(view.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('main')).toContainText(/Wed\s*23/)
  })

  test('the arrows and Today', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    await page.getByRole('button', { name: 'Next month', exact: true }).click()
    await expect(heading(page)).toHaveText('January 2027')
    await page.getByRole('button', { name: 'Previous month', exact: true }).click()
    await page.getByRole('button', { name: 'Previous month', exact: true }).click()
    await expect(heading(page)).toHaveText('November 2026')
    await page.getByRole('button', { name: 'Today' }).click()
    await expect(page).toHaveURL('/month/2026-12-23')

    await page.goto('/week/2026-12-29')
    await page.getByRole('button', { name: 'Next week' }).click()
    await expect(page.getByRole('main')).toContainText(/Tue\s*5/)
    await page.goto('/day/2026-12-31')
    await page.getByRole('button', { name: 'Next day' }).click()
    await expect(heading(page)).toHaveText('January 1, 2027')
  })

  test('the current time, and an hour that suits the day', async ({ page }) => {
    await open(page, '/week/2026-12-23')
    await expect(page.getByText('12:20')).toBeInViewport()
    // The label of 12:00 stays, because it is not covered.
    await expect(page.getByText('12:00', { exact: true })).toBeVisible()
    await page.goto('/day/2026-12-29')
    await expect(entry(page, 9)).toBeInViewport()
    await expect(page.getByText('12:20')).toHaveCount(0)
  })

  test('items at the same time are side by side, and short ones can be read', async ({ page }) => {
    await open(page, '/week/2026-12-29', (tables) => {
      Object.assign(getItem(tables, 2), {
        start_at: '2026-12-28T10:00:00+07:00',
        end_at: '2026-12-28T10:05:00+07:00',
      })
    })
    const boxes = await Promise.all([9, 10, 11].map((number) => getBox(entry(page, number))))
    for (const [index, box] of boxes.entries()) {
      const next = boxes[index + 1]
      if (next) expect(box.x + box.width).toBeLessThanOrEqual(next.x + 1)
    }
    expect((await getBox(entry(page, 2))).height).toBeGreaterThanOrEqual(16)
    await expect(entry(page, 2)).toContainText('Botany')
  })

  test('more items than there is room for', async ({ page }) => {
    await open(page, '/month/2026-12-29', (tables) => {
      const base = getItem(tables, 9)
      for (let index = 0; index < 8; index++) {
        tables.items.push({ ...base, id: getId(40 + index), title: `Extra ${index}` })
      }
    })
    await page.getByRole('button', { name: /\d+ more…$/ }).click()
    const list = page.getByRole('dialog')
    await expect(list).toContainText('Tuesday, Dec 29')
    await expect(list.locator('[data-entry]')).toHaveCount(12)
    await page.keyboard.press('Escape')
    await expect(list).toHaveCount(0)
    await page.getByRole('button', { name: /\d+ more…$/ }).click()
    await list.getByText('Extra 7').click()
    await expect(page).toHaveURL(`/items/${getId(47)}`)
  })

  test('long Thai titles stay in their day', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 })
    const title = 'ประชุมเตรียมงานปฐมนิเทศนักศึกษาใหม่และผู้ปกครองประจำปีการศึกษา'.repeat(3)
    await open(page, '/month/2026-12-17', (tables) => {
      for (const number of [4, 17]) getItem(tables, number).title = title
    })
    for (const [number, date] of [
      [4, '2026-12-14'],
      [17, '2026-12-17'],
    ] as const) {
      const [box, day] = [await getBox(entry(page, number)), await getBox(cell(page, date))]
      expect(box.x).toBeGreaterThanOrEqual(day.x)
      expect(box.x + box.width).toBeLessThanOrEqual(day.x + day.width)
      expect(box.height).toBeLessThan(20)
    }
    await page.goto('/week/2026-12-17')
    const [box, day] = [
      await getBox(entry(page, 17)),
      await getBox(cell(page, '2026-12-17').last()),
    ]
    expect(box.x + box.width).toBeLessThanOrEqual(day.x + day.width + 1)
  })

  test('a narrow window of the same address shows the phone', async ({ page }) => {
    await open(page, '/week/2026-12-29')
    await page.setViewportSize({ width: 402, height: 874 })
    await expect(page.locator('[data-layout="phone"]')).toBeVisible()
    await expect(page.locator('[data-layout="phone"]')).toContainText('Mock exam')
    await page.setViewportSize({ width: 1440, height: 903 })
    await expect(page.getByRole('button', { name: 'Next week' })).toBeVisible()
  })

  test('while loading and after a failure, days do not look free', async ({ page }) => {
    await mockSupabase(page)
    let isBroken = true
    await page.route(`${SUPABASE_URL}/rest/v1/items*`, (route) =>
      isBroken
        ? route.fulfill({
            status: 403,
            json: { code: '42501', message: 'no' },
            headers: { 'access-control-allow-origin': '*' },
          })
        : route.fallback(),
    )
    await page.goto('/')
    await expect(page.getByText('The calendar could not be loaded.')).toBeVisible()
    isBroken = false
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(entry(page, 2)).toBeVisible()
    await expect(page.getByText('The calendar could not be loaded.')).toBeHidden()
  })
})

test.describe('sidebar', () => {
  test('switches calendars on and off', async ({ page }) => {
    const { tables } = await open(page)
    const events = page.getByRole('checkbox', { name: 'Events' })
    await expect(events).toBeChecked()
    await events.click()
    await expect(events).not.toBeChecked()
    await expect(entry(page, 6)).toHaveCount(0)
    expect(tables.categories.find(({ name }) => name === 'Events')?.is_visible).toBe(false)
    await page.getByRole('checkbox', { name: 'Hidden' }).click()
    await expect(entry(page, 15)).toBeVisible()
    // An archived calendar is only in the list of all calendars.
    await expect(page.getByRole('checkbox', { name: 'Lectures' })).toHaveCount(0)
    await page.getByRole('link', { name: 'Edit Calendars' }).click()
    await expect(page.getByRole('heading', { name: 'Calendars', level: 1 })).toBeVisible()
  })

  test('the small month', async ({ page }) => {
    await open(page, '/week/2026-12-23')
    const small = page.getByRole('region', { name: 'Mini calendar' })
    await expect(
      small.getByRole('button', { name: 'Wednesday, December 23, 2026' }),
    ).toHaveAttribute('aria-current', 'date')
    await small.getByRole('button', { name: 'Show next month' }).click()
    await expect(small).toContainText('January 2027')
    await expect(heading(page)).toHaveText('December 2026')
    await small.getByRole('button', { name: 'Monday, January 18, 2027' }).click()
    await expect(page).toHaveURL('/week/2027-01-18')
  })

  test('adding stays possible without the sidebar', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    await page.getByRole('button', { name: 'Sidebar' }).click()
    await expect(page.getByRole('complementary', { name: 'Sidebar' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
    await page.getByRole('link', { name: 'Add', exact: true }).click()
    await expect(page).toHaveURL('/new?date=2026-12-29')
  })
})

test.describe('shortcuts', () => {
  test('change the view and the date', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    await page.keyboard.press('w')
    await expect(page).toHaveURL('/week/2026-12-29')
    await expect(page.getByRole('button', { name: 'Next week' })).toBeVisible()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('main')).toContainText(/Tue\s*5/)
    await expect(page).toHaveURL('/week/2027-01-05')
    await page.keyboard.press('ArrowLeft')
    await expect(page.getByRole('main')).toContainText(/Tue\s*29/)
    await page.keyboard.press('d')
    await expect(heading(page)).toHaveText('December 29, 2026')
    await page.keyboard.press('t')
    await expect(heading(page)).toHaveText('December 23, 2026')
    await expect(page).toHaveURL('/day/2026-12-23')
    await page.keyboard.press('y')
    await expect(heading(page)).toHaveText('2026')
    await expect(page).toHaveURL('/year/2026')
    await page.keyboard.press('m')
    await expect(heading(page)).toHaveText('December 2026')
    await expect(page).toHaveURL('/month/2026-12-23')
    for (const keys of ['Meta+d', 'Control+d', 'Alt+d']) await page.keyboard.press(keys)
    await expect(page).toHaveURL('/month/2026-12-23')
  })

  test('work with a Thai keyboard', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    await page.evaluate(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ไ', code: 'KeyW', bubbles: true, cancelable: true }),
      )
    })
    await expect(page).toHaveURL('/week/2026-12-29')
  })

  test('do nothing while typing or below a sheet', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    await page.keyboard.press('n')
    const form = page.getByRole('dialog', { name: 'New Event' })
    await expect(form.getByLabel('Title')).toHaveValue('New Event')
    await form.getByLabel('Title').fill('')
    await form.getByLabel('Title').pressSequentially('wdy t/')
    await expect(form.getByLabel('Title')).toHaveValue('wdy t/')
    await expect(page).toHaveURL('/new?date=2026-12-29')
    await form.getByLabel('Title').fill('')
    // Beside the fields
    await form.click({ position: { x: 4, y: 60 } })
    await expect(form).toBeFocused()
    await page.keyboard.press('w')
    await expect(page).toHaveURL('/new?date=2026-12-29')
  })

  test('open the search', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    await page.keyboard.press('/')
    await expect(page).toHaveURL('/search')
    await expect(page.getByRole('searchbox')).toBeFocused()
    await page.keyboard.type('week')
    await expect(page).toHaveURL('/search')
    await expect(page.getByRole('searchbox')).toHaveValue('week')
  })
})

test.describe('items', () => {
  test('a click selects and opens, Escape and an empty place deselect', async ({ page }) => {
    await open(page, '/week/2026-12-29')
    await entry(page, 9).click()
    await expect(page).toHaveURL(`/items/${getId(9)}`)
    await expect(entry(page, 9)).toHaveAttribute('data-selected', 'true')
    await page.goBack()
    await expect(entry(page, 9)).toHaveAttribute('data-selected', 'true')
    await page.keyboard.press('Escape')
    await expect(entry(page, 9)).not.toHaveAttribute('data-selected')
  })

  test('one occurrence of a series is selected', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await page.locator(`[data-entry="${getId(1)} 2026-12-16"]`).click()
    await expect(page).toHaveURL(`/items/${getId(1)}?occurrence=2026-12-16`)
    await expect(page.locator('[data-selected]')).toHaveCount(1)
  })

  test('the circle of a task completes it without opening it', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-23')
    const circle = page.getByRole('checkbox', { name: 'Completed: Essay' })
    await circle.click()
    await expect(circle).toBeChecked()
    await circle.press('Space')
    await expect(circle).not.toBeChecked()
    await expect(page).toHaveURL('/month/2026-12-23')
    await expect.poll(() => tables.occurrence_states.length).toBe(1)
  })
})

test.describe('adding', () => {
  test('a double click in a month', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await cell(page, '2026-12-10').dblclick()
    await expect(page).toHaveURL('/new?date=2026-12-10')
  })

  test('a double click at a time, and in the row of whole days', async ({ page }) => {
    await open(page, '/week/2026-12-29')
    const ten = await getBox(entry(page, 11))
    const thursday = await getBox(cell(page, '2026-12-31').last())
    // 10:40 becomes 10:30.
    await page.mouse.dblclick(thursday.x + 40, ten.y + 40)
    await expect(page).toHaveURL('/new?date=2026-12-31&time=10:30')
    const form = page.getByRole('dialog', { name: 'New Event' })
    await expect(form.getByRole('button', { name: 'Date and time: Dec 31, 2026, 10:30 – 11:30' })).toBeVisible()
    await page.goBack()
    await wholeDay(page, '2026-12-31').dblclick()
    await expect(page).toHaveURL('/new?date=2026-12-31&allDay=1')
    await expect(
      form.getByRole('button', { name: 'Date and time: Dec 31, 2026, All day' }),
    ).toBeVisible()
  })

  test('dragging over an empty place marks a time', async ({ page }) => {
    const { tables } = await open(page, '/week/2026-12-29')
    const ten = await getBox(entry(page, 11))
    const thursday = await getBox(cell(page, '2026-12-31').last())
    await drag(page, { x: thursday.x + 40, y: ten.y + 5 }, { y: 1.5 * HOUR_PX })
    await expect(page).toHaveURL(/\/new\?date=2026-12-31&time=10:00&/)
    const form = page.getByRole('dialog', { name: 'New Event' })
    await form.getByLabel('Title').fill('Picnic')
    await form.getByLabel('Title').press('Enter')
    await expect(form).toHaveCount(0)
    expect(tables.items.at(-1)).toMatchObject({
      title: 'Picnic',
      start_at: instant('2026-12-31T10:00:00+07:00'),
      end_at: instant('2026-12-31T11:45:00+07:00'),
    })
  })
})

test.describe('dragging', () => {
  const EXAM = 9

  test('moves an event to another day and time, also after a reload', async ({ page }) => {
    const { tables } = await open(page, '/week/2026-12-29')
    const getAlerts = () =>
      tables.reminders
        .filter(({ item_id }) => item_id === getId(EXAM))
        .map((row) => ({ ...row, id: '' }))
    const alerts = getAlerts()
    const width = await getDayWidth(page, '2026-12-30')
    await drag(page, await getCenter(entry(page, EXAM)), { x: width, y: 1.25 * HOUR_PX })
    await time(page, EXAM, /10:15.*11:45/)
    await expect.poll(() => getItem(tables, EXAM).rev).toBe(2)
    expect(getItem(tables, EXAM)).toMatchObject({
      start_at: instant('2026-12-30T10:15:00+07:00'),
      end_at: instant('2026-12-30T11:45:00+07:00'),
      timezone: 'Asia/Bangkok',
      notes: 'Bring two pens.\nไม่ต้องนำเครื่องคิดเลข',
    })
    expect(getAlerts()).toHaveLength(alerts.length)
    expect(getAlerts()).toEqual(expect.arrayContaining(alerts))
    // A drag is not a click.
    await expect(page).toHaveURL('/week/2026-12-29')

    await page.reload()
    await time(page, EXAM, /10:15.*11:45/)
    const day = await getBox(cell(page, '2026-12-30').last())
    expect((await getCenter(entry(page, EXAM))).x).toBeGreaterThan(day.x)
  })

  test('both edges change the length', async ({ page }) => {
    const { tables } = await open(page, '/week/2026-12-29')
    let box = await getBox(entry(page, EXAM))
    const x = box.x + box.width / 2
    await drag(page, { x, y: box.y + box.height - 1 }, { y: 0.5 * HOUR_PX })
    await time(page, EXAM, /09:00.*11:00/)
    await expect.poll(() => getItem(tables, EXAM).rev).toBe(2)
    box = await getBox(entry(page, EXAM))
    await drag(page, { x, y: box.y + 2 }, { y: -0.25 * HOUR_PX })
    await time(page, EXAM, /08:45.*11:00/)
    await expect.poll(() => getItem(tables, EXAM).rev).toBe(3)
    await page.reload()
    await time(page, EXAM, /08:45.*11:00/)
  })

  test('a move in the month keeps the time', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-23')
    const width = await getDayWidth(page, '2026-12-30')
    await drag(page, await getCenter(entry(page, 2)), { x: 2 * width })
    await expect.poll(() => getItem(tables, 2).start_at).toBe(instant('2026-12-10T09:15:00+07:00'))
    expect(getItem(tables, 2).end_at).toBe(instant('2026-12-10T11:45:00+07:00'))
    // A task has no end, and must not get one.
    await drag(page, await getCenter(entry(page, 12).getByText('Poster')), { x: width })
    await expect.poll(() => getItem(tables, 12).start_at).toBe(instant('2026-12-30T14:00:00+07:00'))
    expect(getItem(tables, 12).end_at).toBeNull()
  })

  test('the last day of an event over several days', async ({ page }) => {
    const { tables } = await open(page, '/month/2027-01-11')
    const width = await getDayWidth(page, '2027-01-12')
    const trip = await getBox(entry(page, 14))
    expect(trip.width).toBeGreaterThan(3.9 * width)
    const edge = { x: trip.x + trip.width - 2, y: trip.y + trip.height / 2 }
    await drag(page, edge, { x: width })
    await expect.poll(() => getItem(tables, 14).end_date).toBe('2027-01-15')
    expect(getItem(tables, 14).start_date).toBe('2027-01-11')
    await drag(page, await getCenter(entry(page, 14)), { x: -width })
    await expect.poll(() => getItem(tables, 14).end_date).toBe('2027-01-14')
    expect(getItem(tables, 14)).toMatchObject({ all_day: true, start_date: '2027-01-10' })
  })

  test('between whole days and times', async ({ page }) => {
    const { tables } = await open(page, '/week/2026-12-29')
    const row = await getBox(wholeDay(page, '2026-12-29'))
    const exam = await getCenter(entry(page, EXAM))
    await drag(page, exam, { y: row.y + row.height / 2 - exam.y })
    await expect.poll(() => getItem(tables, EXAM).all_day).toBe(true)
    expect(getItem(tables, EXAM)).toMatchObject({
      start_at: null,
      end_at: null,
      start_date: '2026-12-29',
      end_date: '2026-12-29',
    })
    const origami = await getBox(entry(page, 11))
    const pill = await getCenter(entry(page, EXAM))
    await drag(page, pill, { y: origami.y + 3 - pill.y })
    await expect.poll(() => getItem(tables, EXAM).all_day).toBe(false)
    expect(getItem(tables, EXAM)).toMatchObject({
      start_at: instant('2026-12-29T10:00:00+07:00'),
      start_date: null,
    })
  })

  test('a failure and a change by another device bring the item back', async ({ page }) => {
    const { tables } = await open(page, '/week/2026-12-29')
    await answer(page, 500, { message: 'no' })
    await drag(page, await getCenter(entry(page, EXAM)), { y: HOUR_PX })
    await expect(
      page
        .getByRole('alert')
        .or(page.getByText(/not be saved/i))
        .first(),
    ).toBeVisible()
    await time(page, EXAM, /09:00.*10:30/)
    await page.unroute(`${SUPABASE_URL}/rest/v1/rpc/save_item`)

    Object.assign(getItem(tables, EXAM), {
      title: 'Changed',
      rev: 5,
      updated_at: '2026-12-23T04:00:00+00:00',
    })
    await drag(page, await getCenter(entry(page, EXAM)), { y: HOUR_PX })
    await expect(page.getByText(/changed on another device/)).toBeVisible()
    await expect(entry(page, EXAM)).toContainText('Changed')
    await time(page, EXAM, /09:00.*10:30/)
    expect(getItem(tables, EXAM).start_at).toBe('2026-12-29T09:00:00+07:00')
  })

  test('three moves before the first answer', async ({ page }) => {
    const { tables } = await open(page, '/week/2026-12-29')
    const waiting: (() => void)[] = []
    let isHeld = true
    await page.route(`${SUPABASE_URL}/rest/v1/rpc/save_item`, async (route) => {
      if (isHeld && route.request().method() === 'POST') {
        await new Promise<void>((resolve) => waiting.push(resolve))
      }
      await route.fallback()
    })
    for (const text of [/10:00.*11:30/, /11:00.*12:30/, /12:00.*13:30/]) {
      await drag(page, await getCenter(entry(page, EXAM)), { y: HOUR_PX })
      await time(page, EXAM, text)
    }
    isHeld = false
    for (const go of waiting) go()
    await expect.poll(() => getItem(tables, EXAM).rev).toBe(4)
    expect(getItem(tables, EXAM).start_at).toBe(instant('2026-12-29T12:00:00+07:00'))
    await time(page, EXAM, /12:00.*13:30/)
    await expect(page.getByText(/changed on another device/)).toHaveCount(0)
  })

  test('Escape cancels, and letting go later does nothing', async ({ page }) => {
    const { requests } = await open(page, '/week/2026-12-29')
    await press(page, await getCenter(entry(page, EXAM)), { y: 2 * HOUR_PX })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(entry(page, EXAM)).toHaveCount(1)
    await time(page, EXAM, /09:00.*10:30/)
    const box = await getBox(entry(page, EXAM))
    await press(page, { x: box.x + 20, y: box.y + box.height - 1 }, { y: HOUR_PX })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await time(page, EXAM, /09:00.*10:30/)
    await press(page, { x: box.x + 340, y: box.y }, { y: HOUR_PX })
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(page).toHaveURL('/week/2026-12-29')
    expect(requests).not.toContain('POST /rest/v1/rpc/save_item')
    // The next click works again.
    await entry(page, EXAM).click()
    await expect(page).toHaveURL(`/items/${getId(EXAM)}`)
  })

  test('a press for the menu takes no keys', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    // A Mac tells only about these two, because the menu gets the rest.
    await page.evaluate(() => {
      const day = document.querySelector('main [data-date="2026-12-24"]')
      const press = { bubbles: true, button: 0, buttons: 1, ctrlKey: true }
      day?.dispatchEvent(new MouseEvent('mousedown', press))
      day?.dispatchEvent(new MouseEvent('contextmenu', press))
    })
    const isTaken = await page.evaluate(() => {
      const reload = { key: 'r', code: 'KeyR', metaKey: true, bubbles: true, cancelable: true }
      return !document.body.dispatchEvent(new KeyboardEvent('keydown', reload))
    })
    expect(isTaken).toBe(false)
    await page.keyboard.press('w')
    await expect(page).toHaveURL('/week/2026-12-23')

    // While something is dragged, a key of the browser is not taken either, but the view stays.
    await page.goto('/week/2026-12-29')
    await press(page, await getCenter(entry(page, EXAM)), { y: HOUR_PX })
    await page.keyboard.press('m')
    await expect(page).toHaveURL('/week/2026-12-29')
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await time(page, EXAM, /09:00.*10:30/)
    await page.keyboard.press('m')
    await expect(page).toHaveURL('/month/2026-12-29')
  })

  test('series stay, and tasks have no edges', async ({ page }) => {
    const { requests } = await open(page, '/month/2026-12-23')
    const width = await getDayWidth(page, '2026-12-30')
    await drag(page, await getCenter(entry(page, 1).first()), { x: width })
    await page.goto('/week/2026-12-29')
    const poster = await getBox(entry(page, 12))
    await drag(page, { x: poster.x + 80, y: poster.y + poster.height + 6 }, { y: 0 })
    expect(requests).not.toContain('POST /rest/v1/rpc/save_item')
  })
})

test('the current time follows the timezone of the device', async ({ page }) => {
  await open(page, '/week/2026-12-23')
  const now = page.getByRole('main').locator('.bg-accent.tabular-nums')
  await expect(now).toHaveText('12:20')
  await page.evaluate(() => {
    const options = { ...Intl.DateTimeFormat().resolvedOptions(), timeZone: 'America/New_York' }
    Intl.DateTimeFormat.prototype.resolvedOptions = () => options
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(now).toHaveText('00:20')
  await expect(entry(page, 6).first()).toContainText('06:15')
})

test.describe('other timezones', () => {
  test.use({ timezoneId: 'America/New_York' })

  test('an item keeps its timezone, and the clocks change', async ({ page }) => {
    const { tables } = await open(page, '/week/2026-10-31', (tables) => {
      const exam: Partial<ItemRow> = {
        // 09:00 to 10:30 in New York, on the day before the clocks go back
        start_at: '2026-10-31T13:00:00+00:00',
        end_at: '2026-10-31T14:30:00+00:00',
      }
      Object.assign(getItem(tables, 9), exam)
    })
    await time(page, 9, /09:00.*10:30/)
    await page.goto('/day/2026-10-31')
    await time(page, 9, /09:00.*10:30/)
    await page.goto('/month/2026-10-31')
    await expect(entry(page, 9)).toHaveText('Mock exam09:00')
    // From Saturday to the Sunday below, on which the clocks have gone back.
    const from = await getCenter(entry(page, 9))
    const to = await getCenter(cell(page, '2026-11-01'))
    await drag(page, from, { x: to.x - from.x, y: to.y - from.y })
    await expect.poll(() => getItem(tables, 9).start_at).toBe('2026-11-01T14:00:00.000Z')
    expect(getItem(tables, 9)).toMatchObject({
      end_at: '2026-11-01T15:30:00.000Z',
      timezone: 'Asia/Bangkok',
    })
    await page.goto('/week/2026-11-01')
    await time(page, 9, /09:00.*10:30/)
  })
})
