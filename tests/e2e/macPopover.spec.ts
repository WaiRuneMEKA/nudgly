import { expect, test, type Page } from '@playwright/test'
import { createSampleData, type Tables } from './sampleData.ts'
import { loseAnswer, mockSupabase, startSignedIn, SUPABASE_URL } from './supabase.ts'

const SIZE = { width: 1440, height: 903 }
const PHONE = { width: 402, height: 874 }

test.use({
  viewport: SIZE,
  timezoneId: 'Asia/Bangkok',
  // Requests that pass through a service worker do not reach the mock in WebKit.
  serviceWorkers: 'block',
})

test.beforeEach(async ({ context, page }) => {
  await startSignedIn(context)
  await page.clock.setFixedTime(new Date('2026-12-23T05:20:00Z'))
})

const SAVE = 'POST /rest/v1/rpc/save_item'
const SAVE_URL = `${SUPABASE_URL}/rest/v1/rpc/save_item`
const DELETE_URL = `${SUPABASE_URL}/rest/v1/rpc/set_item_deleted`
/** The list of all items, not one of them */
const LIST_URL = /\/rest\/v1\/items\?(?!.*[?&]id=eq\.)/
const MONTH = '/month/2026-12-23'
const WEEK = '/week/2026-12-29'
const [GARDEN, BOTANY, BAND, ESSAY, EXAM, ROWING, POSTER, TRIP] = [1, 2, 6, 7, 9, 10, 12, 14]

async function open(page: Page, path = MONTH, change?: (tables: Tables) => void) {
  const tables = createSampleData()
  change?.(tables)
  const requests = await mockSupabase(page, tables)
  await page.goto(path)
  // Items are hidden until they have their place.
  await expect(page.locator('[data-entry]').first()).toBeVisible()
  return { tables, requests, countSaves: () => requests.filter((name) => name === SAVE).length }
}

const getId = (number: number) => `20000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const getItem = (tables: Tables, number: number) => {
  const item = tables.items.find(({ id }) => id === getId(number))
  if (!item) throw new Error('No item')
  return item
}
const entry = (page: Page, number: number) =>
  page.getByRole('main').locator(`[data-entry^="${getId(number)}"]`)
const entryButton = (page: Page, number: number) =>
  page
    .getByRole('main')
    .getByRole('button')
    .filter({ has: page.locator(`[data-entry^="${getId(number)}"]`) })
const draftEntry = (page: Page, title = 'New Event') =>
  page.getByRole('main').locator('[data-selected]').filter({ hasText: title })
const cell = (page: Page, date: string) => page.getByRole('main').locator(`[data-date="${date}"]`)
/** Not one that fades away */
const popover = (page: Page) => page.locator('[data-item-view]:not([data-ghost] *)')
const question = (page: Page) => page.getByRole('dialog', { name: /^Are you sure/ })
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const instant = (text: string) => new Date(text).toISOString()
const field = (page: Page, name: string) => popover(page).getByLabel(name, { exact: true })
const expand = (page: Page) => popover(page).getByRole('button', { name: /^Date and time/ }).click()

async function openItem(page: Page, number: number) {
  // It is hidden until it has its place, also after a reload.
  await expect(entry(page, number).first()).toBeVisible()
  // A month has more weeks above the visible ones.
  const inSight = await entry(page, number).evaluateAll((all) => {
    const area = document.querySelector('main')?.getBoundingClientRect()
    return all.findIndex((element) => {
      const { top, bottom } = element.getBoundingClientRect()
      return area !== undefined && top >= area.top + 40 && bottom <= area.bottom
    })
  })
  await entry(page, number).nth(Math.max(inSight, 0)).click()
  await expect(popover(page)).toBeVisible()
}

const scopeQuestion = (page: Page) =>
  page.getByRole('dialog', { name: 'This is a repeating event.', exact: true })

/** Opens the exam and loads the version of another device, in which it is on every day. */
async function openAsSeries(page: Page, tables: Tables) {
  await openItem(page, EXAM)
  changeElsewhere(tables, EXAM, { rrule: 'FREQ=DAILY' })
  await field(page, 'Title').fill('Typed')
  await field(page, 'Title').press('Enter')
  await popover(page).getByRole('button', { name: 'Load New Version' }).click()
  await expect(popover(page).getByRole('alert')).toContainText('This is the new version')
}

const answer = (page: Page, status: number, json: object) =>
  page.route(SAVE_URL, (route) =>
    route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } }),
  )

/** Holds the requests to an address until the returned function is called. */
async function hold(page: Page, url: string | RegExp) {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  await page.route(url, async (route) => {
    if (route.request().method() !== 'OPTIONS') await promise
    await route.fallback()
  })
  return () => {
    resolve(undefined)
  }
}
const holdSaves = (page: Page) => hold(page, SAVE_URL)

/** Whether closing the window would ask. */
const asksBeforeUnload = (page: Page) =>
  page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })

/** As when the window comes back to the front */
const loadAgain = async (page: Page) => {
  const answer = page.waitForResponse(/\/rest\/v1\/occurrence_states/)
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  })
  await answer
}

const getSelection = (page: Page) =>
  page.evaluate(() => {
    const { activeElement: field } = document
    if (!(field instanceof HTMLInputElement)) return null
    return [field.getAttribute('aria-label'), field.selectionStart, field.selectionEnd]
  })

const changeElsewhere = (tables: Tables, number: number, change: object) =>
  Object.assign(getItem(tables, number), {
    ...change,
    rev: 5,
    updated_at: '2026-12-23T04:00:00+00:00',
  })

/** Beside the item, inside of the window and with an arrow that points at it */
async function expectBeside(page: Page, number: number) {
  await expect(async () => {
    const box = await popover(page).boundingBox()
    const item = await entry(page, number).first().boundingBox()
    const size = page.viewportSize()
    if (!box || !item || !size) throw new Error('Not visible')
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(size.width)
    expect(box.y + box.height).toBeLessThanOrEqual(size.height)
    const gap = Math.max(item.x - box.x - box.width, box.x - item.x - item.width)
    expect(gap).toBeGreaterThan(5)
    expect(gap).toBeLessThan(15)
  }).toPass({ timeout: 5000 })
}

test.describe('the popover', () => {
  test('lies beside its item, and follows it when the window changes', async ({ page }) => {
    await open(page)
    await openItem(page, EXAM)
    await expect(page).toHaveURL(`/items/${getId(EXAM)}`)
    await expect(entry(page, EXAM)).toHaveAttribute('data-selected', 'true')
    await expectBeside(page, EXAM)
    await expect(page.getByRole('dialog', { name: 'Event Details' })).toBeFocused()
    await page.setViewportSize({ width: 1000, height: 700 })
    await expectBeside(page, EXAM)
    await expand(page)
    await expectBeside(page, EXAM)
    await page.setViewportSize({ width: 800, height: 700 })
    await expectBeside(page, EXAM)
  })

  test('stays in the window at every edge', async ({ page }) => {
    await open(page)
    for (const date of ['2026-11-29', '2026-12-05', '2027-01-03', '2027-01-09']) {
      await cell(page, date).dblclick({ position: { x: 60, y: 110 } })
      await expect(draftEntry(page)).toBeVisible()
      await expect(async () => {
        const box = await popover(page).boundingBox()
        if (!box) throw new Error('Not visible')
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.y).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(SIZE.width)
        expect(box.y + box.height).toBeLessThanOrEqual(SIZE.height)
      }).toPass()
      await page.keyboard.press('Escape')
      await expect(popover(page)).toHaveCount(0)
    }
  })

  test('has every field, and saves all of them', async ({ page }) => {
    const { tables, countSaves } = await open(page)
    await openItem(page, BOTANY)
    await field(page, 'Title').fill('Biology')
    await field(page, 'Location').fill('Room 5')
    await field(page, 'Calendar').selectOption('Events')
    await expand(page)
    await field(page, 'Start date').fill('12/10')
    await field(page, 'Start time').fill('930')
    await field(page, 'End time').fill('11.15')
    await field(page, 'Priority').selectOption('Medium')
    await field(page, 'Course').fill('Plants')
    const addNotes = popover(page).getByRole('button', { name: 'Add Notes or URL' })
    if (await addNotes.isVisible()) await addNotes.click()
    await field(page, 'URL').fill('example.com/leaf')
    await field(page, 'Notes').fill('Bring a leaf.')
    await field(page, 'Notes').press('Meta+Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(countSaves()).toBe(1)
    expect(getItem(tables, BOTANY)).toMatchObject({
      title: 'Biology',
      location: 'Room 5',
      category_id: tables.categories.find(({ name }) => name === 'Events')?.id,
      start_at: instant('2026-12-10T09:30:00+07:00'),
      end_at: instant('2026-12-10T11:15:00+07:00'),
      priority: 2,
      course: 'Plants',
      url: 'https://example.com/leaf',
      notes: 'Bring a leaf.',
    })
    await page.reload()
    await expect(entry(page, BOTANY)).toHaveText('Biology09:30')
    await openItem(page, BOTANY)
    await expect(field(page, 'Notes')).toHaveValue('Bring a leaf.')
  })

  test('alerts, also one at its own time', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, BAND)
    await expand(page)
    await field(page, 'Alert').selectOption('1 hour before')
    await field(page, 'Second Alert').selectOption('On date and time')
    await field(page, 'Second Alert date').fill('Dec 22')
    await field(page, 'Second Alert time').fill('8')
    await field(page, 'Second Alert time').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    const alerts = tables.reminders.filter(({ item_id }) => item_id === getId(BAND))
    expect(alerts).toHaveLength(2)
    expect(alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'relative', minutes_before: 60 }),
        expect.objectContaining({
          type: 'absolute',
          remind_at: instant('2026-12-22T08:00:00+07:00'),
        }),
      ]),
    )
  })

  test('a task: completing, no date, and a time again', async ({ page }) => {
    const { tables, countSaves } = await open(page)
    await openItem(page, POSTER)
    const circle = popover(page).getByRole('checkbox', { name: 'Completed: Poster' })
    await circle.click()
    await expect(circle).toBeChecked()
    await circle.click()
    await expect(circle).not.toBeChecked()
    expect(countSaves()).toBe(0)

    // The rev is another one by now, which is no conflict.
    await field(page, 'Title').fill('Big poster')
    await expand(page)
    await field(page, 'Date').uncheck()
    await expect(field(page, 'Due date')).toHaveCount(0)
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, POSTER)).toMatchObject({ title: 'Big poster', start_at: null })

    await page.goto(`/items/${getId(POSTER)}`)
    await expect(popover(page)).toBeVisible()
    await expand(page)
    await field(page, 'Time').check()
    await field(page, 'Due time').fill('16:45')
    await field(page, 'Due date').fill('Dec 30')
    await field(page, 'Due date').press('Enter')
    await expect
      .poll(() => getItem(tables, POSTER).start_at)
      .toBe(instant('2026-12-30T16:45:00+07:00'))
    expect(getItem(tables, POSTER).end_at).toBeNull()
  })

  test('is in the panel beside a day, or a popover when there is no room', async ({ page }) => {
    const { tables } = await open(page, '/day/2026-12-29')
    const panel = page.getByRole('complementary', { name: 'Day' })
    await openItem(page, EXAM)
    await expect(panel.getByLabel('Title')).toHaveValue('Mock exam')
    await expect(panel).not.toContainText('No Event Selected')
    await panel.getByLabel('Location').fill('Hall 5')
    await page.setViewportSize({ width: 800, height: 700 })
    await expect(panel).toBeHidden()
    await expectBeside(page, EXAM)
    await expect(field(page, 'Location')).toHaveValue('Hall 5')
    await page.setViewportSize(SIZE)
    await expect(panel.getByLabel('Location')).toHaveValue('Hall 5')
    await panel.getByLabel('Location').press('Enter')
    await expect(panel).toContainText('No Event Selected')
    expect(getItem(tables, EXAM).location).toBe('Hall 5')
  })
})

test.describe('dates and times', () => {
  test('are typed, and the arrows change them', async ({ page }) => {
    await open(page)
    await openItem(page, EXAM)
    await expand(page)
    const [startDate, startTime] = [field(page, 'Start date'), field(page, 'Start time')]
    await expect(startDate).toHaveValue('Dec 29, 2026')
    // The end moves with the start.
    await startTime.fill('2330')
    await startTime.press('Tab')
    await expect(startTime).toHaveValue('23:30')
    await expect(field(page, 'End date')).toHaveValue('Dec 30, 2026')
    await expect(field(page, 'End time')).toHaveValue('01:00')
    await startTime.press('ArrowUp')
    await startTime.press('ArrowUp')
    await expect(startTime).toHaveValue('00:00')
    await expect(startDate).toHaveValue('Dec 30, 2026')
    await startTime.press('ArrowDown')
    await expect(startTime).toHaveValue('23:45')
    await startDate.press('ArrowDown')
    await expect(startDate).toHaveValue('Dec 28, 2026')
    const [item, day] = [entry(page, EXAM).first(), cell(page, '2026-12-28')]
    await expect
      .poll(async () => {
        const [a, b] = [await item.boundingBox(), await day.boundingBox()]
        return Math.abs((a?.x ?? 0) - (b?.x ?? 0))
      })
      .toBeLessThan(5)
  })

  test('the small month', async ({ page }) => {
    await open(page)
    await openItem(page, EXAM)
    await expand(page)
    await field(page, 'Start date').click()
    await popover(page).getByRole('button', { name: 'Show next month' }).click()
    await popover(page).getByRole('button', { name: 'Thursday, January 7, 2027' }).click()
    await expect(field(page, 'Start date')).toHaveValue('Jan 7, 2027')
    await expect(popover(page).getByRole('button', { name: 'Show next month' })).toHaveCount(0)
    // Only the month closes.
    await field(page, 'Start date').click()
    await page.keyboard.press('Escape')
    await expect(popover(page).getByRole('button', { name: 'Show next month' })).toHaveCount(0)
    await expect(popover(page)).toBeVisible()
    // The next field is the time.
    await field(page, 'Start date').click()
    await page.keyboard.press('Tab')
    await expect(field(page, 'Start time')).toBeFocused()
  })

  test('a text that is no time stays, and nothing is saved', async ({ page }) => {
    const { countSaves } = await open(page)
    await openItem(page, EXAM)
    await expand(page)
    await field(page, 'Start time').fill('25:00')
    await field(page, 'Start time').press('Enter')
    await expect(popover(page).getByRole('alert')).toContainText('Type a time')
    await cell(page, '2026-12-10').click({ position: { x: 60, y: 90 } })
    await expect(field(page, 'Start time')).toHaveValue('25:00')
    expect(countSaves()).toBe(0)
    await field(page, 'Start time').press('Escape')
    await expect(field(page, 'Start time')).toHaveValue('09:00')
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(countSaves()).toBe(0)
  })
})

test.describe('creating', () => {
  test('a draft is in the calendar at once and moves with its date', async ({ page }) => {
    const { tables, countSaves } = await open(page)
    await cell(page, '2026-12-10').dblclick()
    await expect(field(page, 'Title')).toBeFocused()
    await expect(draftEntry(page)).toBeVisible()
    await page.keyboard.type('Picnic')
    await expect(field(page, 'Title')).toHaveValue('Picnic')
    await expect(draftEntry(page, 'Picnic')).toBeVisible()
    await expand(page)
    await field(page, 'Start date').fill('Feb 3, 2027')
    await field(page, 'Start date').press('Tab')
    // The calendar goes there.
    await expect(heading(page)).toHaveText('February 2027')
    await expect(
      cell(page, '2027-02-03').locator('[data-entry]').filter({ hasText: 'Picnic' }),
    ).toBeVisible()
    expect(countSaves()).toBe(0)
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(countSaves()).toBe(1)
    expect(tables.items.at(-1)).toMatchObject({
      title: 'Picnic',
      start_at: instant('2027-02-03T13:00:00+07:00'),
    })
    await expect(page).toHaveURL('/month/2027-02-03')
    await page.reload()
    await expect(page.getByRole('main').getByText('Picnic')).toBeVisible()
  })

  test('N and Add, and a draft without changes goes away', async ({ page }) => {
    const { countSaves } = await open(page)
    await page.keyboard.press('n')
    await expect(field(page, 'Title')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await expect(draftEntry(page)).toHaveCount(0)

    await page.getByRole('link', { name: 'Add', exact: true }).click()
    await expect(field(page, 'Title')).toHaveValue('New Event')
    await field(page, 'Title').fill('  ')
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(countSaves()).toBe(0)
  })

  test('Return keeps a new item as it is, a click outside and Back do not', async ({ page }) => {
    const { tables, countSaves } = await open(page)
    const count = tables.items.length
    const ways = [
      () => page.keyboard.press('Escape'),
      () => cell(page, '2026-12-10').click({ position: { x: 60, y: 90 } }),
      () => page.goBack(),
    ]
    for (const close of ways) {
      await page.keyboard.press('n')
      await expect(field(page, 'Title')).toBeFocused()
      await close()
      await expect(popover(page)).toHaveCount(0)
      await expect(page).toHaveURL(MONTH)
    }
    expect(countSaves()).toBe(0)

    await cell(page, '2026-12-10').dblclick({ position: { x: 60, y: 90 } })
    await expect(field(page, 'Title')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    await expect(cell(page, '2026-12-10')).toContainText('New Event')
    expect(tables.items).toHaveLength(count + 1)
    expect(tables.items.at(-1)).toMatchObject({ title: 'New Event', kind: 'event' })

    await page.keyboard.press('n')
    await field(page, 'Calendar').selectOption('Homework')
    await expect(field(page, 'Title')).toHaveValue('New Task')
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(tables.items.at(-1)).toMatchObject({ title: 'New Task', kind: 'task' })
  })

  test('marked times are kept by a click outside, but not by Escape', async ({ page }) => {
    const { tables, countSaves } = await open(page, WEEK)
    const mark = async (place: { x: number; y: number }, by: { x: number; y: number }) => {
      await page.mouse.move(place.x, place.y)
      await page.mouse.down()
      await page.mouse.move(place.x + by.x, place.y + by.y, { steps: 8 })
      await page.mouse.up()
      await expect(field(page, 'Title')).toBeFocused()
    }
    const origami = await entry(page, 11).boundingBox()
    const thursday = await cell(page, '2026-12-31').last().boundingBox()
    if (!origami || !thursday) throw new Error('Not visible')
    const ten = { x: thursday.x + 40, y: origami.y + 5 }
    await mark(ten, { x: 0, y: 90 })
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    expect(countSaves()).toBe(0)

    await mark(ten, { x: 0, y: 90 })
    await page.mouse.click(ten.x, ten.y + 200)
    await expect(popover(page)).toHaveCount(0)
    expect(countSaves()).toBe(1)
    expect(tables.items.at(-1)).toMatchObject({
      title: 'New Event',
      start_at: instant('2026-12-31T10:00:00+07:00'),
      end_at: instant('2026-12-31T11:45:00+07:00'),
    })

    // Without a title, the times are still something that was chosen.
    await mark({ ...ten, y: ten.y + 180 }, { x: 0, y: 60 })
    await field(page, 'Title').fill('')
    await page.mouse.click(ten.x, ten.y + 100)
    await expect(popover(page).getByRole('alert')).toContainText('Type a title')
    expect(countSaves()).toBe(1)
    await page.keyboard.press('Escape')
    await question(page).getByRole('button', { name: 'Discard Changes' }).click()
    await expect(popover(page)).toHaveCount(0)

    // One whole day, which is as long as after a double click
    const row = await cell(page, '2027-01-01').nth(1).boundingBox()
    if (!row) throw new Error('Not visible')
    await mark({ x: row.x + 30, y: row.y + row.height - 4 }, { x: 40, y: 0 })
    await page.mouse.click(ten.x, ten.y + 200)
    await expect(popover(page)).toHaveCount(0)
    expect(countSaves()).toBe(2)
    expect(tables.items.at(-1)).toMatchObject({ all_day: true, start_date: '2027-01-01' })
  })

  test('without a title, everything else stays with a message', async ({ page }) => {
    const { tables, countSaves } = await open(page)
    await page.keyboard.press('n')
    await field(page, 'Title').fill('')
    await field(page, 'Location').fill('Park')
    await cell(page, '2026-12-10').click({ position: { x: 60, y: 90 } })
    await expect(popover(page).getByRole('alert')).toContainText('Type a title')
    await expect(field(page, 'Location')).toHaveValue('Park')
    expect(countSaves()).toBe(0)
    await field(page, 'Title').fill('Walk')
    await expect(popover(page).getByRole('alert')).toBeEmpty()
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(tables.items.at(-1)).toMatchObject({ title: 'Walk', location: 'Park' })
  })

  test('a lost answer does not create it twice', async ({ page }) => {
    const { tables } = await open(page)
    const count = tables.items.length
    let isLost = true
    await page.route(SAVE_URL, async (route) => {
      if (!isLost || route.request().method() !== 'POST') return route.fallback()
      isLost = false
      const { payload } = route.request().postDataJSON() as {
        payload: { id: string; reminders: Tables['reminders'] }
      }
      const base = getItem(tables, EXAM)
      tables.items.push({ ...base, ...payload, rev: 1, updated_at: '2026-12-23T05:00:01+00:00' })
      tables.reminders.push(
        ...payload.reminders.map((row, index) => ({
          ...row,
          id: getId(70 + index),
          item_id: payload.id,
        })),
      )
      await route.abort()
    })
    await page.keyboard.press('n')
    await expect(field(page, 'Title')).toBeFocused()
    await page.keyboard.type('Once')
    await page.keyboard.press('Enter')
    await expect(popover(page).getByRole('alert')).toContainText('Check your connection')
    await expect(field(page, 'Title')).toHaveValue('Once')
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(tables.items).toHaveLength(count + 1)
  })
})

test.describe('saving', () => {
  test('nothing changed is no request, whatever closes it', async ({ page }) => {
    const { countSaves } = await open(page)
    const ways = [
      () => page.keyboard.press('Enter'),
      () => page.keyboard.press('Escape'),
      () => cell(page, '2026-12-10').click({ position: { x: 60, y: 90 } }),
      () => page.goBack(),
    ]
    for (const close of ways) {
      await openItem(page, EXAM)
      await close()
      await expect(popover(page)).toHaveCount(0)
      await expect(page).toHaveURL(MONTH)
    }
    expect(countSaves()).toBe(0)
  })

  test('a click outside and Back save', async ({ page }) => {
    const { tables, countSaves } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('First')
    await cell(page, '2026-12-10').click({ position: { x: 60, y: 90 } })
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM).title).toBe('First')
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Second')
    await page.goBack()
    await expect(popover(page)).toHaveCount(0)
    await expect(page).toHaveURL(MONTH)
    expect(getItem(tables, EXAM).title).toBe('Second')
    expect(countSaves()).toBe(2)
  })

  test('Escape asks before changes are lost', async ({ page }) => {
    const { tables, countSaves } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Other')
    await page.keyboard.press('Escape')
    await question(page).getByRole('button', { name: 'Keep Editing' }).click()
    await expect(field(page, 'Title')).toHaveValue('Other')
    await page.keyboard.press('Escape')
    await question(page).getByRole('button', { name: 'Discard Changes' }).click()
    await expect(popover(page)).toHaveCount(0)
    await expect(entry(page, EXAM)).toContainText('Mock exam')
    expect(countSaves()).toBe(0)
    expect(getItem(tables, EXAM).title).toBe('Mock exam')
  })

  test('one click on another item saves the first one and opens it', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Saved first')
    await entry(page, BOTANY).click()
    await expect(field(page, 'Title')).toHaveValue('Botany')
    await expect(page).toHaveURL(`/items/${getId(BOTANY)}`)
    expect(getItem(tables, EXAM).title).toBe('Saved first')
    await page.goBack()
    await expect(page).toHaveURL(MONTH)
  })

  test('a double click on an empty place saves the first one and adds', async ({ page }) => {
    const { tables } = await open(page)
    const release = await holdSaves(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Saved first')
    await cell(page, '2026-12-10').dblclick({ position: { x: 60, y: 90 } })
    await expect(field(page, 'Title')).toHaveValue('Saved first')
    release()
    await expect(page.getByRole('dialog', { name: 'New Event' })).toBeVisible()
    await expect(page).toHaveURL('/new?date=2026-12-10')
    expect(getItem(tables, EXAM).title).toBe('Saved first')
  })

  test('links and buttons outside work with one click', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Before the link')
    await page.getByRole('link', { name: 'Settings' }).click()
    await expect(page).toHaveURL('/settings')
    expect(getItem(tables, EXAM).title).toBe('Before the link')
    await page.goBack()
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Before the button')
    await page.getByRole('button', { name: 'Week', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Next week' })).toBeVisible()
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM).title).toBe('Before the button')
  })

  test('an end before the start keeps it open, also for another item', async ({ page }) => {
    const { countSaves } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Typed')
    await expand(page)
    await field(page, 'End time').fill('08:00')
    await entry(page, BOTANY).click()
    await expect(popover(page).getByRole('alert')).toContainText('The end must be after the start.')
    await expect(field(page, 'Title')).toHaveValue('Typed')
    await expect(field(page, 'End time')).toHaveValue('08:00')
    await page.goBack()
    await expect(field(page, 'Title')).toHaveValue('Typed')
    await expect(page).toHaveURL(`/items/${getId(EXAM)}`)
    expect(countSaves()).toBe(0)
    // The other item does not open later.
    await field(page, 'End time').fill('12')
    await field(page, 'End time').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    await expect(page).toHaveURL(MONTH)
  })

  test('a failure keeps everything that was typed', async ({ page }) => {
    const { tables } = await open(page)
    await answer(page, 500, { message: 'no' })
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Typed')
    await field(page, 'Notes').fill('Also typed')
    let count = 0
    page.on('request', (request) => {
      if (request.url() === SAVE_URL && request.method() === 'POST') count++
    })
    // The failure comes between the press and the click, which must not try again.
    const firstAnswer = page.waitForResponse(SAVE_URL)
    await entry(page, BOTANY).hover()
    await page.mouse.down()
    await firstAnswer
    await expect(popover(page).getByRole('alert')).toContainText('could not be saved')
    await page.mouse.up()
    await expect(popover(page).locator('form')).toHaveAttribute('aria-busy', 'false')
    expect(count).toBe(1)
    await expect(field(page, 'Title')).toHaveValue('Typed')
    // Back tries again, and the same happens.
    const secondAnswer = page.waitForResponse(SAVE_URL)
    await page.goBack()
    await secondAnswer
    await expect(popover(page).locator('form')).toHaveAttribute('aria-busy', 'false')
    await expect(popover(page).getByRole('alert')).toContainText('could not be saved')
    await expect(field(page, 'Notes')).toHaveValue('Also typed')
    await page.unroute(SAVE_URL)
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({ title: 'Typed', notes: 'Also typed' })
    await expect(page).toHaveURL(MONTH)
  })

  test('a change by another device is not overwritten', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    changeElsewhere(tables, EXAM, { location: 'Elsewhere' })
    await field(page, 'Title').fill('Typed')
    await field(page, 'Title').press('Enter')
    await expect(popover(page).getByRole('alert')).toContainText('changed on another device')
    expect(getItem(tables, EXAM).title).toBe('Mock exam')
    await popover(page).getByRole('button', { name: 'Load New Version' }).click()
    await expect(field(page, 'Location')).toHaveValue('Elsewhere')
    await expect(field(page, 'Title')).toHaveValue('Typed')
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({ title: 'Typed', location: 'Elsewhere' })
  })

  test('an item that became a series elsewhere asks what is meant', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    changeElsewhere(tables, EXAM, { rrule: 'FREQ=WEEKLY;BYDAY=TU' })
    await field(page, 'Title').fill('Typed')
    await field(page, 'Title').press('Enter')
    await popover(page).getByRole('button', { name: 'Load New Version' }).click()
    await expand(page)
    await expect(field(page, 'Repeat')).toHaveValue('weekly')
    await field(page, 'Title').press('Enter')
    const scopes = page.getByRole('dialog', { name: 'This is a repeating event.', exact: true })
    await scopes.getByRole('button', { name: 'Cancel' }).click()
    await expect(field(page, 'Title')).toHaveValue('Typed')
    await expect(field(page, 'Title')).toBeFocused()
    expect(getItem(tables, EXAM).title).toBe('Mock exam')

    await field(page, 'Title').press('Enter')
    await scopes.getByRole('button', { name: 'Save for All Future Events' }).click()
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({ title: 'Typed', rrule: 'FREQ=WEEKLY;BYDAY=TU' })
  })

  test('deleting an item that became a series elsewhere', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    changeElsewhere(tables, EXAM, { rrule: 'FREQ=WEEKLY;BYDAY=TU' })
    await field(page, 'Title').fill('Typed')
    await field(page, 'Title').press('Enter')
    await popover(page).getByRole('button', { name: 'Load New Version' }).click()
    const count = tables.occurrence_states.length
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await question(page).getByRole('button', { name: 'Delete Event' }).click()
    await page
      .getByRole('dialog', { name: /This is a repeating event\.$/ })
      .getByRole('button', { name: 'Delete This Event Only' })
      .click()
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM).deleted_at).toBeNull()
    expect(tables.occurrence_states).toHaveLength(count + 1)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect.poll(() => tables.occurrence_states.length).toBe(count)
  })

  test('the question for the scope stays when the window gets narrow and wide', async ({ page }) => {
    const { tables, requests } = await open(page)
    await openAsSeries(page, tables)
    await field(page, 'Title').press('Enter')
    await expect(scopeQuestion(page)).toBeVisible()
    await page.setViewportSize(PHONE)
    await expect(page.getByRole('heading', { name: 'Edit Event' })).toBeVisible()
    await expect(scopeQuestion(page)).toBeVisible()
    await scopeQuestion(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(scopeQuestion(page)).toHaveCount(0)
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Typed')

    // It can be asked again, and answered in the other layout.
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(scopeQuestion(page)).toBeVisible()
    await page.setViewportSize(SIZE)
    await expect(popover(page)).toBeVisible()
    await scopeQuestion(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(popover(page).locator('form')).toHaveAttribute('aria-busy', 'false')
    expect(requests.join()).not.toContain('edit_occurrence')

    await field(page, 'Title').press('Enter')
    await expect(scopeQuestion(page)).toBeVisible()
    await page.setViewportSize(PHONE)
    await scopeQuestion(page).getByRole('button', { name: 'Save for All Future Events' }).click()
    await expect(page.getByLabel('Title', { exact: true })).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({ title: 'Typed', rrule: 'FREQ=DAILY' })
    expect(requests.filter((name) => name.endsWith('edit_occurrence'))).toHaveLength(1)
  })

  test('typed text stays after loading a new version, also while the list is old', async ({
    page,
  }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    changeElsewhere(tables, EXAM, { location: 'Elsewhere' })
    const release = await hold(page, LIST_URL)
    await field(page, 'Title').fill('Typed')
    await field(page, 'Notes').fill('Also typed')
    await field(page, 'Title').press('Enter')
    await expect(popover(page).getByRole('alert')).toContainText('changed on another device')
    await popover(page).getByRole('button', { name: 'Load New Version' }).click()
    await expect(popover(page).getByRole('alert')).toContainText('This is the new version')
    const expectAll = async () => {
      await expect(field(page, 'Location')).toHaveValue('Elsewhere')
      await expect(field(page, 'Title')).toHaveValue('Typed')
      await expect(field(page, 'Notes')).toHaveValue('Also typed')
    }
    await expectAll()
    const answer = page.waitForResponse(LIST_URL)
    release()
    await answer
    await expectAll()
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({
      title: 'Typed',
      notes: 'Also typed',
      location: 'Elsewhere',
    })
  })

  test('kept texts show after loading a new version', async ({ page }) => {
    const { tables } = await open(page, MONTH, (tables) => {
      Object.assign(getItem(tables, BOTANY), { notes: '', url: '', course: '' })
    })
    await openItem(page, BOTANY)
    await expand(page)
    await popover(page).getByRole('button', { name: 'Add Notes or URL' }).click()
    await field(page, 'Notes').fill('Typed notes')
    await field(page, 'URL').fill('example.com')
    await field(page, 'Course').fill('Biology')
    changeElsewhere(tables, BOTANY, { location: 'Elsewhere' })
    await field(page, 'Title').press('Enter')
    await expect(popover(page).getByRole('alert')).toContainText('changed on another device')
    await popover(page).getByRole('button', { name: 'Load New Version' }).click()
    await expect(field(page, 'Location')).toHaveValue('Elsewhere')
    const expectAll = async () => {
      await expect(field(page, 'Notes')).toHaveValue('Typed notes')
      await expect(field(page, 'URL')).toHaveValue('example.com')
      await expect(field(page, 'Course')).toHaveValue('Biology')
    }
    await expectAll()
    await expect(field(page, 'Start time')).toBeVisible()
    // The button that had the focus is gone.
    await expect(popover(page)).toBeFocused()

    // The other layout has other fields.
    await page.setViewportSize(PHONE)
    await expect(page.getByRole('heading', { name: 'Edit Event' })).toBeVisible()
    await page.setViewportSize(SIZE)
    await expectAll()
  })

  for (const [name, isFailing] of [
    ['works', false],
    ['fails', true],
  ] as const) {
    test(`Back while an untouched new item is saved: it ${name}`, async ({ page }) => {
      const { tables } = await open(page)
      const count = tables.items.length
      await page.keyboard.press('n')
      await expect(field(page, 'Title')).toBeFocused()
      if (isFailing) await answer(page, 500, { code: 'XX000', message: 'no' })
      const release = await holdSaves(page)
      await page.keyboard.press('Enter')
      await expect(popover(page).locator('form')).toHaveAttribute('aria-busy', 'true')
      expect(await asksBeforeUnload(page)).toBe(true)
      await page.goBack()
      await page.waitForTimeout(200)
      await expect(popover(page)).toBeVisible()
      release()
      if (isFailing) {
        await expect(popover(page).getByRole('alert')).toContainText('could not be saved')
        await expect(field(page, 'Title')).toHaveValue('New Event')
        // Nor is it lost by the next Back.
        await page.goBack()
        await page.waitForTimeout(300)
        await expect(popover(page).getByRole('alert')).toContainText('could not be saved')
        expect(tables.items).toHaveLength(count)
      } else {
        await expect(popover(page)).toHaveCount(0)
        await expect(page).toHaveURL(MONTH)
        expect(tables.items).toHaveLength(count + 1)
      }
    })
  }

  test('the window gets narrow and wide while it is saved, and that fails', async ({ page }) => {
    await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Typed')
    await answer(page, 500, { code: 'XX000', message: 'no' })
    const release = await holdSaves(page)
    await field(page, 'Title').press('Enter')
    const form = popover(page).locator('form')
    await expect(form).toHaveAttribute('aria-busy', 'true')
    await page.setViewportSize(PHONE)
    await expect(page.getByRole('heading', { name: 'Edit Event' })).toBeVisible()
    await page.setViewportSize(SIZE)
    await expect(form).toHaveAttribute('aria-busy', 'true')
    await cell(page, '2026-12-10').click({ position: { x: 60, y: 90 } })
    await page.waitForTimeout(200)
    release()
    await expect(popover(page).getByRole('alert')).toContainText('could not be saved')
    await expect(form).toHaveAttribute('aria-busy', 'false')
    await expect(field(page, 'Title')).toHaveValue('Typed')
    await field(page, 'Title').fill('Typed again')
  })

  test('the narrow window cannot be changed while it is saved', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Typed')
    const release = await holdSaves(page)
    await field(page, 'Title').press('Enter')
    await expect(popover(page).locator('form')).toHaveAttribute('aria-busy', 'true')
    await page.setViewportSize(PHONE)
    const title = page.getByLabel('Title', { exact: true })
    await expect(title).toHaveValue('Typed')
    await title.click({ force: true })
    await page.keyboard.type(' and more')
    await expect(title).toHaveValue('Typed')
    release()
    await expect(title).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({ title: 'Typed' })
  })

  test('the narrow window can be changed again when saving fails', async ({ page }) => {
    await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Typed')
    await answer(page, 500, { code: 'XX000', message: 'no' })
    const release = await holdSaves(page)
    await field(page, 'Title').press('Enter')
    await expect(popover(page).locator('form')).toHaveAttribute('aria-busy', 'true')
    await page.setViewportSize(PHONE)
    const title = page.getByLabel('Title', { exact: true })
    await title.click({ force: true })
    await expect(title).not.toBeFocused()
    release()
    await expect(page.getByRole('alert').filter({ hasText: 'could not be saved' })).toBeVisible()
    await title.click()
    await expect(title).toBeFocused()
    await title.press('End')
    await page.keyboard.type(' and more')
    await expect(title).toHaveValue('Typed and more')
  })

  test('deleted on another device', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Notes').fill('Do not lose this')
    changeElsewhere(tables, EXAM, { deleted_at: '2026-12-23T04:00:00+00:00' })
    await cell(page, '2026-12-10').click({ position: { x: 60, y: 90 } })
    await expect(popover(page).getByRole('alert')).toContainText('changed or deleted on another device')
    await expect(field(page, 'Notes')).toHaveValue('Do not lose this')
  })

  test('what was not touched goes back exactly', async ({ page }) => {
    const exact = {
      timezone: 'America/New_York',
      start_at: '2026-12-29T02:00:30+00:00',
      end_at: '2026-12-29T03:30:45+00:00',
    }
    const { tables } = await open(page, MONTH, (tables) => {
      Object.assign(getItem(tables, EXAM), exact)
    })
    const getAlerts = () =>
      tables.reminders
        .filter(({ item_id }) => item_id === getId(EXAM))
        .map((row) => ({ ...row, id: '' }))
    const alerts = getAlerts()
    await openItem(page, EXAM)
    await expand(page)
    await field(page, 'Start time').click()
    await field(page, 'Title').fill('Only the title')
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({ ...exact, title: 'Only the title' })
    expect(getAlerts()).toEqual(expect.arrayContaining(alerts))
    expect(getAlerts()).toHaveLength(alerts.length)
  })
})

test.describe('deleting', () => {
  test('with the button and Undo', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await expect(popover(page)).toHaveCount(0)
    await expect(entry(page, EXAM)).toHaveCount(0)
    expect(getItem(tables, EXAM).deleted_at).not.toBeNull()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(entry(page, EXAM)).toBeVisible()
    expect(getItem(tables, EXAM).deleted_at).toBeNull()
  })

  test('with the key, but not while typing, and a series asks first', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Location').fill('Hall 5')
    await field(page, 'Location').press('Backspace')
    await expect(popover(page)).toBeVisible()
    expect(getItem(tables, EXAM).deleted_at).toBeNull()
    await page.keyboard.press('Escape')
    await question(page).getByRole('button', { name: 'Discard Changes' }).click()
    await expect(popover(page)).toHaveCount(0)
    await page.keyboard.press('Delete')
    await expect(entry(page, EXAM)).toHaveCount(0)
    await openItem(page, ROWING)
    await page.keyboard.press('Backspace')
    await expect(popover(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await page.keyboard.press('Backspace')
    await expect(entry(page, ROWING)).toHaveCount(0)

    await openItem(page, GARDEN)
    await page.keyboard.press('Backspace')
    await expect(popover(page)).toBeVisible()
    await expect(question(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await page.keyboard.press('Backspace')
    await question(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(entry(page, GARDEN).first()).toBeVisible()
    expect(getItem(tables, GARDEN).deleted_at).toBeNull()
  })

  test('a change by another device that does not show yet is not deleted', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Typed')
    changeElsewhere(tables, EXAM, { notes: 'From the phone' })
    // The list is loaded again, but the form keeps what it has.
    const answer = page.waitForResponse(/\/rest\/v1\/occurrence_states/)
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })
    await answer
    await expect(field(page, 'Notes')).toHaveValue(/^Bring two pens/)
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await question(page).getByRole('button', { name: 'Delete Event' }).click()
    await expect(popover(page).getByRole('alert')).toContainText('changed on another device')
    expect(getItem(tables, EXAM).deleted_at).toBeNull()
    await popover(page).getByRole('button', { name: 'Load New Version' }).click()
    await expect(field(page, 'Notes')).toHaveValue('From the phone')
    await expect(field(page, 'Title')).toHaveValue('Typed')
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await question(page).getByRole('button', { name: 'Delete Event' }).click()
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM).deleted_at).not.toBeNull()
  })

  test.describe('an occurrence after a lost answer', () => {
    /** Opens a series on every day at its first occurrence, and moves that by a day without an answer. */
    async function moveWithoutAnswer(page: Page, scope: string) {
      const { tables } = await open(page)
      await openAsSeries(page, tables)
      await expand(page)
      const start = field(page, 'Start date')
      await start.click()
      await start.press('ArrowDown')
      await start.press('Tab')
      await loseAnswer(page, 'edit_occurrence')
      await field(page, 'Title').press('Enter')
      await scopeQuestion(page).getByRole('button', { name: scope }).click()
      await expect(popover(page).getByRole('alert')).toContainText('Check your connection')
      return tables
    }
    async function remove(page: Page, scope: string) {
      await popover(page).getByRole('button', { name: 'Delete Event' }).click()
      await question(page).getByRole('button', { name: 'Delete Event' }).click()
      await page
        .getByRole('dialog', { name: /This is a repeating event\.$/ })
        .getByRole('button', { name: scope })
        .click()
    }
    const getCancelled = (tables: Tables) =>
      tables.occurrence_states
        .filter(({ is_cancelled }) => is_cancelled)
        .map(({ item_id, occurrence_key }) => [item_id, occurrence_key])

    test('all future: deletes the open one, and not the next', async ({ page }) => {
      const tables = await moveWithoutAnswer(page, 'Save for All Future Events')
      const { start_at } = getItem(tables, EXAM)
      const day = String(start_at).slice(0, 10)
      expect(['2026-12-28', '2026-12-30']).toContain(day)
      await remove(page, 'Delete This Event Only')
      await expect(popover(page)).toHaveCount(0)
      expect(getCancelled(tables)).toEqual([[getId(EXAM), day]])
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await expect.poll(() => getCancelled(tables)).toEqual([])
    })

    test('this only: deletes the item that it has become', async ({ page }) => {
      const tables = await moveWithoutAnswer(page, 'Save for This Event Only')
      const created = tables.items.at(-1)
      expect(created).toMatchObject({ title: 'Typed', rrule: null })
      const cancelled = getCancelled(tables)
      // The later ones are in the series, which this one has left.
      await remove(page, 'Delete All Future Events')
      await expect(popover(page).getByRole('alert')).toContainText('changed on another device')
      expect(created?.deleted_at).toBeNull()
      expect(getItem(tables, EXAM)).toMatchObject({ rrule: 'FREQ=DAILY', deleted_at: null })

      await remove(page, 'Delete This Event Only')
      await expect(popover(page)).toHaveCount(0)
      expect(tables.items.find(({ id }) => id === created?.id)?.deleted_at).not.toBeNull()
      expect(getCancelled(tables)).toEqual(cancelled)
    })

    test('nothing is deleted when someone else has changed it since', async ({ page }) => {
      const tables = await moveWithoutAnswer(page, 'Save for All Future Events')
      changeElsewhere(tables, EXAM, { location: 'Elsewhere' })
      await remove(page, 'Delete This Event Only')
      await expect(popover(page).getByRole('alert')).toContainText('changed on another device')
      expect(getCancelled(tables)).toEqual([])
      expect(getItem(tables, EXAM).deleted_at).toBeNull()
    })
  })

  test('a click outside while it is deleted saves nothing', async ({ page }) => {
    const { tables, countSaves } = await open(page)
    const release = await hold(page, DELETE_URL)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Not wanted')
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await question(page).getByRole('button', { name: 'Delete Event' }).click()
    await expect(popover(page).locator('form')).toHaveAttribute('aria-busy', 'true')
    await entry(page, BOTANY).click()
    await page.waitForTimeout(300)
    expect(countSaves()).toBe(0)
    release()
    // The click counts after the answer.
    await expect(field(page, 'Title')).toHaveValue('Botany')
    expect(countSaves()).toBe(0)
    expect(getItem(tables, EXAM)).toMatchObject({ title: 'Mock exam' })
    expect(getItem(tables, EXAM).deleted_at).not.toBeNull()
  })

  test('the key means the item that has the focus', async ({ page }) => {
    const { tables, requests } = await open(page)
    const countDeletes = () => requests.filter((name) => name.endsWith('set_item_deleted')).length
    await openItem(page, BOTANY)
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await expect(entry(page, BOTANY)).toHaveAttribute('data-selected', 'true')
    const others = [
      page.getByRole('checkbox', { name: 'Navy' }),
      entryButton(page, EXAM),
    ]
    for (const other of others) {
      await other.focus()
      await page.keyboard.press('Backspace')
      await page.waitForTimeout(200)
      expect(countDeletes()).toBe(0)
    }
    await entryButton(page, BOTANY).focus()
    await page.keyboard.press('Backspace')
    await expect(entry(page, BOTANY)).toHaveCount(0)
    expect(getItem(tables, BOTANY).deleted_at).not.toBeNull()
    expect(countDeletes()).toBe(1)
  })

  test('the key leaves the open item alone, wherever the focus is', async ({ page }) => {
    const { tables, requests } = await open(page)
    await openItem(page, BOTANY)
    for (const other of [
      page.getByRole('checkbox', { name: 'Navy' }),
      entryButton(page, EXAM),
      entryButton(page, BOTANY),
      popover(page),
      popover(page).getByRole('button', { name: 'Delete Event' }),
    ]) {
      await other.focus()
      await page.keyboard.press('Backspace')
      await page.waitForTimeout(200)
      await expect(popover(page)).toBeVisible()
    }
    expect(requests.some((name) => name.endsWith('set_item_deleted'))).toBe(false)
    expect(getItem(tables, BOTANY).deleted_at).toBeNull()
  })

  test('the key does nothing when the selected item is out of sight', async ({ page }) => {
    const { requests } = await open(page, WEEK)
    await openItem(page, EXAM)
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    const box = await entry(page, EXAM).boundingBox()
    if (!box) throw new Error('Not visible')
    await page.mouse.move(box.x + 20, box.y + 20)
    await page.mouse.wheel(0, 3000)
    await page.waitForTimeout(300)
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    })
    await page.keyboard.press('Delete')
    await page.waitForTimeout(200)
    expect(requests.some((name) => name.endsWith('set_item_deleted'))).toBe(false)
  })

  test('asks when something is not saved', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Typed')
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await question(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(field(page, 'Title')).toHaveValue('Typed')
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await question(page).getByRole('button', { name: 'Delete Event' }).click()
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({ title: 'Mock exam' })
    expect(getItem(tables, EXAM).deleted_at).not.toBeNull()
  })
})

test.describe('the focus', () => {
  for (const [place, path] of [
    ['popover', MONTH],
    ['panel of a day', '/day/2026-12-29'],
  ] as const) {
    test(`stays when another device changes the item: ${place}`, async ({ page }) => {
      const { tables } = await open(page, path)
      await openItem(page, EXAM)
      await expand(page)
      const title = field(page, 'Title')
      await title.click()
      await title.press('ArrowLeft')
      await title.evaluate((input: HTMLInputElement) => {
        input.setSelectionRange(4, 4)
      })
      changeElsewhere(tables, EXAM, { title: 'Mock exams', location: 'From the phone' })
      await loadAgain(page)
      await expect(field(page, 'Location')).toHaveValue('From the phone')
      expect(await getSelection(page)).toEqual(['Title', 4, 4])
      await page.keyboard.press('Backspace')
      await expect(title).toHaveValue('Moc exams')
      await expect(field(page, 'Start time')).toBeVisible()
      await page.keyboard.press('Enter')
      await expect(popover(page)).toHaveCount(0)
      expect(getItem(tables, EXAM)).toMatchObject({
        title: 'Moc exams',
        location: 'From the phone',
        deleted_at: null,
      })
    })
  }

  test('stays in a time when another device changes the item', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await expand(page)
    await field(page, 'Start time').selectText()
    changeElsewhere(tables, EXAM, { location: 'From the phone' })
    await loadAgain(page)
    await expect(field(page, 'Location')).toHaveValue('From the phone')
    await page.keyboard.type('13:30')
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({
      start_at: instant('2026-12-29T13:30:00+07:00'),
      deleted_at: null,
    })
  })

  test('goes back to its place after Keep Editing', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await expand(page)
    const title = field(page, 'Title')
    await title.fill('Typed')
    const select = (name: string, start: number, end: number) =>
      field(page, name).evaluate(
        (input: HTMLInputElement, range) => {
          input.focus()
          input.setSelectionRange(...range)
        },
        [start, end] as [number, number],
      )
    for (const [name, start, end] of [
      ['Title', 2, 2],
      ['Title', 1, 3],
      // This one selects everything when it gets the focus.
      ['Start time', 2, 2],
    ] as const) {
      for (const answer of ['button', 'Escape']) {
        await select(name, start, end)
        await page.keyboard.press('Escape')
        await expect(question(page)).toBeVisible()
        if (answer === 'Escape') await page.keyboard.press('Escape')
        else await question(page).getByRole('button', { name: 'Keep Editing' }).click()
        await expect(question(page)).toHaveCount(0)
        expect(await getSelection(page)).toEqual([name, start, end])
      }
    }
    await select('Title', 2, 2)
    await page.keyboard.press('Escape')
    await question(page).getByRole('button', { name: 'Keep Editing' }).click()
    await page.keyboard.type('XY')
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({ title: 'TyXYped' })
  })

  test('goes into the fields that a button opens', async ({ page }) => {
    const { tables } = await open(page, MONTH, (tables) => {
      Object.assign(getItem(tables, BOTANY), { notes: '', url: '' })
    })
    await openItem(page, BOTANY)
    await expand(page)
    await expect(field(page, 'All Day')).toBeFocused()
    await page.keyboard.press('Backspace')
    await popover(page).getByRole('button', { name: 'Add Notes or URL' }).click()
    await expect(field(page, 'URL')).toBeFocused()
    await page.keyboard.press('Backspace')
    await expect(popover(page)).toBeVisible()
    expect(getItem(tables, BOTANY).deleted_at).toBeNull()

    // A field does not go away while it is emptied.
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    Object.assign(getItem(tables, ROWING), { course: 'X' })
    await page.goto(MONTH)
    await openItem(page, ROWING)
    await field(page, 'Course').click()
    await page.keyboard.press('Backspace')
    await expect(field(page, 'Course')).toBeFocused()
    await page.keyboard.type('Y')
    await expect(field(page, 'Course')).toHaveValue('Y')
  })

  for (const path of [MONTH, '/day/2026-12-29']) {
    test(`Backspace and Return lose nothing, wherever it is: ${path}`, async ({ page }) => {
      test.setTimeout(90_000)
      const { tables, requests } = await open(page, path)
      const places = popover(page).locator('input, textarea, select, button, a[href]')
      const openAll = async () => {
        await openItem(page, EXAM)
        await expand(page)
        await expect(field(page, 'Notes')).toBeVisible()
      }
      await openAll()
      const count = await places.count()
      expect(count).toBeGreaterThan(12)
      for (const place of [popover(page), ...(await places.all())]) {
        await place.focus()
        await page.keyboard.press('Backspace')
        await page.keyboard.press('Delete')
        await expect(popover(page)).toBeVisible()
      }
      expect(requests).not.toContain('POST /rest/v1/rpc/set_item_deleted')
      await page.goto(path)

      // Return can close it, but what was typed is saved then.
      for (let index = -1; index < count; index++) {
        const typed = `Typed ${index}`
        await openAll()
        await field(page, 'Title').fill(typed)
        const place = index < 0 ? popover(page) : places.nth(index)
        // These would open a menu of the system or another page.
        if (index >= 0 && (await place.evaluate((e) => e.matches('select, a')))) {
          await page.reload()
          continue
        }
        await place.focus()
        await page.keyboard.press('Enter')
        await page.waitForTimeout(150)
        if (await question(page).isVisible()) {
          await question(page).getByRole('button', { name: 'Cancel' }).click()
        }
        if ((await popover(page).count()) > 0) {
          await expect(field(page, 'Title')).toHaveValue(typed)
          await field(page, 'Title').press('Enter')
        }
        await expect(popover(page)).toHaveCount(0)
        expect(getItem(tables, EXAM)).toMatchObject({ title: typed, deleted_at: null })
      }
    })
  }
})

test.describe('keys', () => {
  /** As Safari sends the key that ends a composition */
  const composeWith = (page: Page, key: string) =>
    page.evaluate((key) => {
      const options = { key, code: key, keyCode: 229, bubbles: true, cancelable: true }
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', options))
    }, key)

  test('one that comes before the next view is drawn counts', async ({ page }) => {
    const { requests } = await open(page, WEEK)
    const pressWithNextView = (key: string) =>
      page.evaluate((key) => {
        const push = history.pushState.bind(history)
        history.pushState = (...values) => {
          push(...values)
          history.pushState = push
          const options = { key, bubbles: true, cancelable: true }
          document.body.dispatchEvent(new KeyboardEvent('keydown', options))
        }
      }, key)
    await entryButton(page, EXAM).focus()
    await pressWithNextView('/')
    await page.getByRole('button', { name: 'Month', exact: true }).click()
    await expect(page.getByRole('searchbox')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('searchbox')).toHaveCount(0)
    await expect(page).toHaveURL(/\/month\//)

    // Except for the one that deletes, because something else can be selected by then.
    await openItem(page, BOTANY)
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await pressWithNextView('Delete')
    await page.getByRole('button', { name: 'Week', exact: true }).click()
    await expect(page).toHaveURL(/\/week\//)
    await page.waitForTimeout(300)
    expect(requests).not.toContain('POST /rest/v1/rpc/set_item_deleted')
  })

  test('those of a composition do not close it', async ({ page }) => {
    const { countSaves } = await open(page)
    await page.keyboard.press('n')
    await field(page, 'Title').fill('日本')
    for (const key of ['Enter', 'Escape']) {
      await composeWith(page, key)
      await page.waitForTimeout(200)
      await expect(question(page)).toHaveCount(0)
      await expect(field(page, 'Title')).toHaveValue('日本')
    }
    expect(countSaves()).toBe(0)
  })

  const holdKey = async (page: Page, key: string) => {
    for (let count = 0; count < 12; count++) {
      await page.keyboard.down(key)
      await page.waitForTimeout(count === 0 ? 300 : 40)
    }
    await page.keyboard.up(key)
    await page.waitForTimeout(300)
  }

  test('Return that is held down adds one item', async ({ page }) => {
    const { countSaves } = await open(page)
    await page.getByRole('link', { name: 'Add', exact: true }).focus()
    await holdKey(page, 'Enter')
    // It has opened the new item, and that waits for another Return.
    await expect(field(page, 'Title')).toHaveValue('New Event')
    expect(countSaves()).toBe(0)
    await holdKey(page, 'Enter')
    expect(countSaves()).toBe(1)
    await expect(popover(page)).toHaveCount(0)
  })

  test('N that is held down types nothing', async ({ page }) => {
    const { countSaves } = await open(page)
    await holdKey(page, 'n')
    await expect(field(page, 'Title')).toHaveValue('New Event')
    await page.keyboard.type('nn')
    await expect(field(page, 'Title')).toHaveValue('nn')
    expect(countSaves()).toBe(0)
  })
})

test.describe('addresses', () => {
  test('of an item, of its form and of a new one', async ({ page }) => {
    await open(page, `/items/${getId(TRIP)}`)
    // The calendar is where the item is.
    await expect(heading(page)).toHaveText('January 2027')
    await expect(field(page, 'Title')).toHaveValue('Winter trip')
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await expect(page).toHaveURL('/month/2027-01-11')

    await page.goto(`/items/${getId(EXAM)}/edit`)
    await expect(field(page, 'Title')).toHaveValue('Mock exam')
    await expectBeside(page, EXAM)
    await page.goto('/new?date=2027-03-04')
    await expect(heading(page)).toHaveText('March 2027')
    await expect(draftEntry(page)).toBeVisible()
  })

  test('of an occurrence, and of items that cannot be found', async ({ page }) => {
    await open(page, `/items/${getId(GARDEN)}?occurrence=2027-02-06`, (tables) => {
      Object.assign(getItem(tables, ROWING), { rrule: 'FREQ=DAILY' })
      tables.occurrence_states.push({
        item_id: getId(ROWING),
        occurrence_key: '2026-12-29',
        completed_at: null,
        is_cancelled: true,
      })
    })
    await expect(heading(page)).toHaveText('February 2027')
    await expect(field(page, 'Title')).toHaveValue('Garden club')
    await expect(popover(page)).toContainText('Feb 6, 2027')
    // Without a date it is the first one that is left.
    await page.goto(`/items/${getId(ROWING)}`)
    await expect(field(page, 'Title')).toHaveValue('Rowing')
    await expect(popover(page)).toContainText('Dec 30, 2026')
    await page.goto(`/items/${getId(99)}`)
    await expect(popover(page)).toContainText('This item no longer exists.')
    // In the middle, because there is nothing to point at.
    await expect(async () => {
      const box = await popover(page).boundingBox()
      expect((box?.x ?? 0) + (box?.width ?? 0) / 2).toBeCloseTo(SIZE.width / 2, -1)
    }).toPass()
    // An item in a hidden calendar shows while it is open.
    await page.goto(`/items/${getId(15)}`)
    await expect(entry(page, 15)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(entry(page, 15)).toHaveCount(0)
  })

  test('from the search, and from a day with many items', async ({ page }) => {
    await open(page, MONTH, (tables) => {
      const base = getItem(tables, EXAM)
      for (let index = 0; index < 8; index++) {
        tables.items.push({ ...base, id: getId(40 + index), title: `Extra ${index}` })
      }
    })
    await page.getByRole('button', { name: /\d+ more…$/ }).click()
    await page.getByRole('dialog').getByText('Extra 7').click()
    await expect(field(page, 'Title')).toHaveValue('Extra 7')
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)

    await page.keyboard.press('/')
    await page.getByRole('searchbox').fill('trip')
    await page.getByRole('link', { name: /Winter trip/ }).click()
    await expect(field(page, 'Title')).toHaveValue('Winter trip')
    await expect(heading(page)).toHaveText('January 2027')
    await page.goBack()
    await expect(page.getByRole('searchbox')).toHaveValue('trip')
  })

  test('typed text stays when the window gets narrow and wide', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Typed')
    await page.setViewportSize(PHONE)
    const sheet = page.getByRole('heading', { name: 'Edit Event' })
    await expect(sheet).toBeVisible()
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Typed')
    await page.setViewportSize(SIZE)
    await expect(field(page, 'Title')).toHaveValue('Typed')
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM).title).toBe('Typed')

    await page.setViewportSize(PHONE)
    await page.goto('/new?date=2026-12-10')
    await page.getByLabel('Title', { exact: true }).fill('From the phone')
    await page.setViewportSize(SIZE)
    await expect(field(page, 'Title')).toHaveValue('From the phone')
  })

  test('a time that is still being typed stays too', async ({ page }) => {
    const { tables } = await open(page)
    await openItem(page, EXAM)
    await expand(page)
    await field(page, 'Start time').fill('13:30')
    await page.setViewportSize(PHONE)
    await expect(page.getByRole('heading', { name: 'Edit Event' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Starts/ }).last()).toContainText('13:30')
    await page.setViewportSize(SIZE)
    await expect(popover(page)).toContainText('13:30 – 15:00')
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM).start_at).toBe(instant('2026-12-29T13:30:00+07:00'))
  })
})

test.describe('the calendar follows the item', () => {
  const move = (number: number, day: string) => (tables: Tables) => {
    Object.assign(getItem(tables, number), {
      start_at: `${day}T09:15:00+07:00`,
      end_at: `${day}T10:15:00+07:00`,
    })
  }
  const search = async (page: Page, text: string) => {
    await page.keyboard.press('/')
    await page.getByRole('searchbox').fill(text)
    await page.getByRole('link', { name: new RegExp(text) }).click()
    await expect(popover(page)).toBeVisible()
  }
  /** The address was changed without end before, until the browser refused. */
  const countReplaced = (page: Page) =>
    page.evaluate(() => (window as Window & { replaced?: number }).replaced ?? 0)
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const counter = window as Window & { replaced?: number }
      const replace = history.replaceState.bind(history)
      history.replaceState = (...values) => {
        counter.replaced = (counter.replaced ?? 0) + 1
        replace(...values)
      }
    })
  })
  const expectQuiet = async (page: Page) => {
    await expect(popover(page)).toHaveCount(0)
    const before = await countReplaced(page)
    await page.waitForTimeout(500)
    expect((await countReplaced(page)) - before).toBeLessThan(3)
    // WebKit refuses after 100 times, and then it is quiet too.
    expect(before).toBeLessThan(40)
  }
  const openYear = async (page: Page, year: string, change?: (tables: Tables) => void) => {
    const tables = createSampleData()
    change?.(tables)
    await mockSupabase(page, tables)
    await page.goto(`/year/${year}`)
    await expect(heading(page)).toHaveText(year)
    return tables
  }

  test('from a year and the search', async ({ page }) => {
    await openYear(page, '2026', move(BOTANY, '2026-06-10'))
    await search(page, 'Botany')
    await expect(heading(page)).toHaveText('June 2026')
    await page.keyboard.press('Escape')
    await expectQuiet(page)
    await expect(page).toHaveURL('/year/2026')
    await page.getByRole('button', { name: 'Month', exact: true }).click()
    await expect(page).toHaveURL(MONTH)
  })

  test('by its address, when a year was shown last', async ({ page }) => {
    await openYear(page, '2026', move(BOTANY, '2026-03-10'))
    await page.goto(`/items/${getId(BOTANY)}`)
    await expect(popover(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expectQuiet(page)
    await expect(heading(page)).toHaveText('2026')
  })

  test('a new item in a year gets another date', async ({ page }) => {
    const tables = await openYear(page, '2025')
    for (const [date, year] of [
      ['Feb 20, 2025', '2025'],
      ['Mar 5, 2027', '2027'],
    ] as const) {
      await page.keyboard.press('n')
      await expect(field(page, 'Title')).toBeFocused()
      await page.keyboard.type('Trip')
      await expand(page)
      await field(page, 'Start date').fill(date)
      await field(page, 'Start date').press('Enter')
      await expectQuiet(page)
      await expect(page).toHaveURL(`/year/${year}`)
      expect(tables.items.at(-1)).toMatchObject({ title: 'Trip' })
    }
  })

  test('Today and Back lead to the day from before', async ({ page }) => {
    await open(page, MONTH, move(BOTANY, '2027-03-10'))
    await page.getByRole('button', { name: 'Week', exact: true }).click()
    await expect(page).toHaveURL('/week/2026-12-23')
    await page.getByRole('button', { name: 'Month', exact: true }).click()
    await expect(page).toHaveURL(MONTH)
    await search(page, 'Botany')
    await page.keyboard.press('Escape')
    await expectQuiet(page)
    await expect(page).toHaveURL('/month/2027-03-10')
    await page.getByRole('button', { name: 'Today' }).click()
    await expect(page).toHaveURL(MONTH)
    await expect(heading(page)).toHaveText('December 2026')
    await page.waitForTimeout(300)
    await expect(page).toHaveURL(MONTH)

    await search(page, 'Botany')
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL('/month/2027-03-10')
    await page.keyboard.press('h')
    await expect(page).toHaveURL(MONTH)
    await expect(heading(page)).toHaveText('December 2026')
    await page.goBack()
    await expect(page).toHaveURL('/week/2026-12-23')
    await expect(page.getByRole('main')).toContainText(/Wed\s*23/)
  })

  test('an item from a notification opens on the view of now', async ({ page }) => {
    await open(page, `/items/${getId(BOTANY)}`)
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    const week = page.getByRole('button', { name: 'Week', exact: true })
    await week.click()
    await expect(week).toHaveAttribute('aria-pressed', 'true')
    // As from the service worker, without anything below
    await page.evaluate((path) => {
      history.pushState(null, '', path)
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    }, `/items/${getId(EXAM)}`)
    await expect(field(page, 'Title')).toHaveValue('Mock exam')
    await expect(week).toHaveAttribute('aria-pressed', 'true')
  })
})

test.describe('the files of the calendar', () => {
  const FAILED = 'The calendar could not be loaded.'
  for (const type of ['css', 'js', '*']) {
    test(`Retry loads them after a failure: ${type}`, async ({ page }) => {
      await mockSupabase(page, createSampleData())
      const url = `**/assets/EventGrid-*.${type}`
      await page.route(url, (route) => route.abort())
      await page.goto(MONTH)
      await expect(page.getByText(FAILED)).toBeVisible()
      await page.keyboard.press('n')
      await expect(page).toHaveURL('/new?date=2026-12-23')
      // Nobody presses the next key within a few milliseconds.
      await page.waitForTimeout(100)
      await page.keyboard.press('Escape')
      await expect(page).toHaveURL(MONTH)
      await page.unroute(url)
      await page.getByRole('button', { name: 'Retry' }).click()
      // Not every browser asks again for a script that has failed.
      const reload = page.getByRole('button', { name: 'Reload' })
      await expect(entry(page, BOTANY).or(reload)).toBeVisible()
      if (await reload.isVisible()) await reload.click()
      await expect(entry(page, BOTANY)).toBeVisible()
      await expect(page.getByText(FAILED)).toHaveCount(0)
      // With its styles
      const box = await cell(page, '2026-12-23').boundingBox()
      expect(box?.width).toBeLessThan(200)
    })
  }

  test('a double click before the page of the item is there opens it once', async ({ page }) => {
    const { promise: isReleased, resolve: release } = Promise.withResolvers<undefined>()
    await page.route(/\/assets\/items-.*\.js/, async (route) => {
      await isReleased
      await route.continue()
    })
    const { tables } = await open(page)
    await entryButton(page, EXAM).dblclick()
    await expect(page).toHaveURL(`/items/${getId(EXAM)}`)
    // Another one does not come on top of it either.
    await entryButton(page, BOTANY).click()
    release(undefined)
    await field(page, 'Title').fill('Typed')
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    await expect(page).toHaveURL(MONTH)
    expect(getItem(tables, EXAM)).toMatchObject({ title: 'Typed' })
  })

  test('Escape leads back while the page of the item is still loading', async ({ page }) => {
    await mockSupabase(page, createSampleData())
    const release = await hold(page, '**/assets/items-*.js')
    await page.goto(MONTH)
    await expect(entry(page, BOTANY)).toBeVisible()
    await page.keyboard.press('n')
    await expect(page).toHaveURL('/new?date=2026-12-23')
    await expect(popover(page)).toHaveCount(0)
    await page.waitForTimeout(100)
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(MONTH)
    release()
    await page.keyboard.press('n')
    await expect(field(page, 'Title')).toBeFocused()
  })

  test('an update has removed them', async ({ page }) => {
    await mockSupabase(page, createSampleData())
    // The host answers with the page of the app then.
    const url = '**/assets/EventGrid-*'
    await page.route(url, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Nudgly</title>',
      }),
    )
    await page.goto(`/items/${getId(EXAM)}`)
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL('/')
    // The new page asks for files with other names, which are there.
    const loaded = page.waitForEvent('load')
    await page.getByRole('button', { name: 'Reload' }).click()
    await loaded
  })

  test('text from the narrow window is not lost without a question', async ({ page }) => {
    await page.setViewportSize(PHONE)
    await mockSupabase(page, createSampleData())
    await page.route('**/assets/EventGrid-*', (route) => route.abort())
    await page.goto('/new?date=2026-12-10')
    await page.getByLabel('Title', { exact: true }).fill('From the phone')
    await page.setViewportSize(SIZE)
    await expect(page.getByText(FAILED)).toBeVisible()
    await page.keyboard.press('Escape')
    await question(page).getByRole('button', { name: 'Keep Editing' }).click()
    await expect(question(page)).toHaveCount(0)
    await page.setViewportSize(PHONE)
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('From the phone')
    await page.setViewportSize(SIZE)
    await expect(page.getByText(FAILED)).toBeVisible()
    await page.keyboard.press('Escape')
    await question(page).getByRole('button', { name: 'Discard Changes' }).click()
    await expect(page).toHaveURL('/')
  })
})

test('a series closes without a question when nothing was changed, and its tasks can be completed', async ({ page }) => {
  const { tables, requests } = await open(page, MONTH, (tables) => {
    Object.assign(getItem(tables, ESSAY), { rrule: 'FREQ=WEEKLY;BYDAY=WE' })
  })
  await openItem(page, GARDEN)
  await expect(field(page, 'Title')).toHaveValue('Garden club')
  await expect(popover(page).getByRole('button', { name: 'Delete Event' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(popover(page)).toHaveCount(0)
  await openItem(page, ESSAY)
  const count = tables.occurrence_states.length
  await popover(page).getByRole('checkbox', { name: 'Completed: Essay' }).click()
  await expect(popover(page).getByRole('checkbox')).toBeChecked()
  await expect.poll(() => tables.occurrence_states.length).toBe(count + 1)
  expect(requests).not.toContain(SAVE)
  expect(requests.join()).not.toContain('edit_occurrence')
})

test.describe('dragging', () => {
  const drag = async (page: Page, number: number, y: number) => {
    const box = await entry(page, number).first().boundingBox()
    if (!box) throw new Error('Not visible')
    const [x, top] = [box.x + box.width / 2, box.y + 20]
    await page.mouse.move(x, top)
    await page.mouse.down()
    await page.mouse.move(x, top + y / 2, { steps: 5 })
    await page.mouse.move(x, top + y, { steps: 5 })
    await page.mouse.up()
  }

  /**
   * After its first move, the exam begins later than the rowing, which then takes the place on the left.
   * Until that is drawn, the mouse would go down on the wrong item.
   */
  const waitForColumns = async (page: Page) => {
    const getLeft = async (number: number) =>
      (await entry(page, number).first().boundingBox())?.x ?? NaN
    await expect.poll(async () => (await getLeft(EXAM)) > (await getLeft(ROWING))).toBe(true)
  }

  test('the open item closes it, and editing starts from the new time', async ({ page }) => {
    const { tables } = await open(page, WEEK)
    await openItem(page, EXAM)
    await drag(page, EXAM, 60)
    await expect(popover(page)).toHaveCount(0)
    await expect(entry(page, EXAM).first()).toContainText('10:00')
    await expect.poll(() => getItem(tables, EXAM).rev).toBe(2)
    await waitForColumns(page)

    // The next change waits until the move is saved.
    const release = await holdSaves(page)
    await drag(page, EXAM, 60)
    await expect(entry(page, EXAM).first()).toContainText('11:00')
    await entry(page, EXAM).first().click()
    await expect(popover(page)).toBeVisible()
    await expect(field(page, 'Title')).toHaveCount(0)
    release()
    await field(page, 'Title').fill('Moved and typed')
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({
      title: 'Moved and typed',
      start_at: instant('2026-12-29T11:00:00+07:00'),
    })
  })

  test('a dropped item never goes back to its old place', async ({ page }) => {
    await open(page, WEEK)
    // Every state of the page counts, also one that shows for a moment only.
    await page.evaluate((id) => {
      const log = window as Window & { places?: string[] }
      const main = document.querySelector('main')
      const read = () => {
        const all = [...document.querySelectorAll(`main [data-entry^="${id}"]`)]
        const text = all.map((element) => element.textContent.slice(9, 14)).join()
        if (log.places && log.places.at(-1) !== text) log.places.push(text)
      }
      if (main) {
        const options = { subtree: true, childList: true, characterData: true }
        new MutationObserver(read).observe(main, options)
      }
      window.addEventListener('mouseup', () => (log.places = []), true)
    }, getId(EXAM))
    for (const [y, before, after] of [
      [60, '09:00', '10:00'],
      [60, '10:00', '11:00'],
      [-60, '11:00', '10:00'],
      [-60, '10:00', '09:00'],
      [60, '09:00', '10:00'],
      [60, '10:00', '11:00'],
    ] as const) {
      await drag(page, EXAM, y)
      await expect(entry(page, EXAM)).toHaveCount(1)
      await expect(entry(page, EXAM)).toContainText(after)
      await page.waitForTimeout(150)
      const places = await page.evaluate(
        () => (window as Window & { places?: string[] }).places ?? [],
      )
      // Right after the drop, the copy that was dragged is still there.
      expect(places.slice(places.indexOf(after))).not.toContain(before)
    }
  })

  test('closing the window asks until the last move is saved', async ({ page }) => {
    const { tables } = await open(page, WEEK)
    const release = await holdSaves(page)
    expect(await asksBeforeUnload(page)).toBe(false)
    await drag(page, EXAM, 60)
    await expect(entry(page, EXAM).first()).toContainText('10:00')
    await waitForColumns(page)
    await drag(page, EXAM, 60)
    await expect(entry(page, EXAM).first()).toContainText('11:00')
    expect(await asksBeforeUnload(page)).toBe(true)
    release()
    await expect.poll(() => getItem(tables, EXAM).rev).toBe(3)
    await expect.poll(() => asksBeforeUnload(page)).toBe(false)
    await page.reload()
    await expect(entry(page, EXAM).first()).toContainText('11:00')
  })

  test('nothing moves while there are changes', async ({ page }) => {
    const { tables, countSaves } = await open(page, WEEK)
    await openItem(page, EXAM)
    await field(page, 'Title').fill('Typed')
    await drag(page, EXAM, 60)
    await expect(field(page, 'Title')).toHaveValue('Typed')
    expect(countSaves()).toBe(0)
    await field(page, 'Title').press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(getItem(tables, EXAM)).toMatchObject({
      title: 'Typed',
      start_at: '2026-12-29T09:00:00+07:00',
    })
  })
})

test('the keyboard: Return opens, Tab goes through, and the focus comes back', async ({ page }) => {
  await open(page)
  const button = entryButton(page, BOTANY)
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(popover(page)).toBeFocused()
  await expect(popover(page)).not.toHaveAttribute('aria-modal')
  await page.keyboard.press('Tab')
  await expect(field(page, 'Title')).toBeFocused()
  for (const name of ['Calendar', 'Location']) {
    await page.keyboard.press('Tab')
    await expect(field(page, name)).toBeFocused()
  }
  // The keys of the calendar type here.
  await page.keyboard.type('wdt')
  await expect(field(page, 'Location')).toHaveValue(/wdt$/)
  await page.keyboard.press('Enter')
  await expect(popover(page)).toHaveCount(0)
  await expect(button).toBeFocused()
})
