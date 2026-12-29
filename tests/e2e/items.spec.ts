import { expect, test, type Locator, type Page } from '@playwright/test'
import type { Reminder } from '../../shared/alerts.ts'
import { createSampleData } from './sampleData.ts'
import { openEditSheet } from './sheets.ts'
import { mockSupabase, startSignedIn, SUPABASE_URL } from './supabase.ts'
import { chooseTime, expectTime } from './timeWheel.ts'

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

/** The tables change like the database does. */
async function open(page: Page, path = '/') {
  const tables = createSampleData()
  const requests = await mockSupabase(page, tables)
  await page.goto(path)
  return { tables, requests }
}

const ITEM = '20000000-0000-4000-8000-0000000000'
const sheet = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const day = (page: Page, name: string) => page.getByRole('main', { name })
const menu = (within: Locator, name: string) => within.getByRole('combobox', { name, exact: true })
const chosen = (within: Locator, name: string) => menu(within, name).locator('option:checked')
const question = (page: Page) => page.getByRole('dialog', { name: /^Are you sure/ })

const failSaving = (page: Page, status: number, json: object) =>
  page.route(`${SUPABASE_URL}/rest/v1/rpc/save_item`, (route) =>
    route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } }),
  )

test.describe('adding', () => {
  test('an event on the selected day, at the next full hour', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-10')
    await page.getByRole('link', { name: 'Add', exact: true }).click()
    const form = sheet(page, 'New Event')
    const add = form.getByRole('button', { name: 'Add' })
    await expect(add).toBeDisabled()
    await expect(form.getByRole('button', { name: 'Starts: Dec 10, 2026' })).toBeVisible()
    await expectTime(form, 'Starts, time', '13:00')
    await expectTime(form, 'Ends, time', '14:00')

    await form.getByLabel('Title').fill('  ')
    await expect(add).toBeDisabled()
    await form.getByLabel('Title').fill('Picnic')
    // The end moves with the start.
    await chooseTime(form, 'Starts, time', '23:30')
    await expectTime(form, 'Ends, time', '00:30')
    await expect(form.getByRole('button', { name: 'Ends: Dec 11, 2026' })).toBeVisible()
    await chooseTime(form, 'Starts, time', '10:15')
    await form.getByLabel('URL').fill('example.com/map')
    await add.click()

    await expect(form).toHaveCount(0)
    await expect(page).toHaveURL('/month/2026-12-10')
    await expect(day(page, 'Thursday, December 10')).toContainText(/Picnic.*10:15.*11:15/)
    expect(tables.items.at(-1)).toMatchObject({
      title: 'Picnic',
      start_at: '2026-12-10T03:15:00.000Z',
      end_at: '2026-12-10T04:15:00.000Z',
      timezone: 'Asia/Bangkok',
      url: 'https://example.com/map',
    })
  })

  test('a day from the month picker, and an end that is too early', async ({ page }) => {
    await open(page, '/new?date=2026-12-23')
    const form = sheet(page, 'New Event')
    await form.getByLabel('Title').fill('Picnic')
    await form.getByRole('button', { name: /^Starts:/ }).click()
    await expect(form.getByRole('group', { name: 'Starts, calendar' })).toBeVisible()
    await form.getByRole('button', { name: 'Next month' }).click()
    await form.getByRole('button', { name: /January 5, 2027/ }).click()
    await expect(form.getByRole('button', { name: 'Ends: Jan 5, 2027' })).toBeVisible()

    await chooseTime(form, 'Ends, time', '08:00')
    await expect(form.getByText('The end must be after the start.')).toBeVisible()
    await expect(form.getByRole('button', { name: 'Add' })).toBeDisabled()
    await chooseTime(form, 'Ends, time', '20:00')
    await expect(form.getByRole('button', { name: 'Add' })).toBeEnabled()
  })

  test('a task without a date says that it was added', async ({ page }) => {
    const { tables } = await open(page)
    await page.getByRole('link', { name: 'Add', exact: true }).click()
    const event = sheet(page, 'New Event')
    await event.getByLabel('Title').fill('Return books')
    // The calendar decides what it is, and brings its alerts.
    await menu(event, 'Calendar').selectOption({ label: 'Homework' })
    const form = sheet(page, 'New Task')
    await expect(chosen(form, 'Alert')).toHaveText('2 hours before')
    await expect(chosen(form, 'Second Alert')).toHaveText('1 day before')
    await form.getByRole('switch', { name: 'Date' }).click()
    await form.getByRole('button', { name: 'Add' }).click()

    await expect(page.getByText('Added without a date')).toBeVisible()
    expect(tables.items.at(-1)).toMatchObject({ kind: 'task', start_at: null, start_date: null })
    expect(tables.reminders.filter(({ item_id }) => item_id === tables.items.at(-1)?.id)).toEqual(
      [],
    )
    await page.getByRole('link', { name: 'Show' }).click()
    await expect(page.getByRole('heading', { name: 'Return books' })).toBeVisible()
  })

  test('alerts of an all-day event, and a failed save that keeps the text', async ({ page }) => {
    const { tables } = await open(page, '/new?date=2026-12-23')
    const form = sheet(page, 'New Event')
    await form.getByLabel('Title').fill('Museum')
    await form.getByLabel('Notes').fill('Bring a pencil')
    await form.getByRole('switch', { name: 'All-day' }).click()
    // One hour and one day before become the same day and one day before.
    await expect(chosen(form, 'Alert')).toHaveText('On the day (9:00)')
    await expect(chosen(form, 'Second Alert')).toHaveText('1 day before (9:00)')
    await menu(form, 'Second Alert').selectOption({ label: '2 days before (9:00)' })

    await page.route(`${SUPABASE_URL}/rest/v1/rpc/save_item`, (route) => route.abort())
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form.getByRole('alert')).toContainText('Check your connection')
    await expect(form.getByLabel('Notes')).toHaveValue('Bring a pencil')
    await page.unrouteAll()
    await mockSupabase(page, tables)
    await form.getByRole('button', { name: 'Add' }).click()

    await expect(form).toHaveCount(0)
    const item = tables.items.at(-1)
    expect(item).toMatchObject({
      all_day: true,
      start_date: '2026-12-23',
      end_date: '2026-12-23',
      start_at: null,
    })
    expect(tables.reminders.filter(({ item_id }) => item_id === item?.id)).toMatchObject([
      { type: 'all_day', days_before: 0, at_time: '09:00' },
      { type: 'all_day', days_before: 2, at_time: '09:00' },
      { type: 'all_day', days_before: 7, at_time: '09:00' },
    ])
  })

  test('a lost answer does not create the item twice', async ({ page }) => {
    const { tables } = await open(page, '/new?date=2026-12-23')
    const count = tables.items.length
    const form = sheet(page, 'New Event')
    await form.getByLabel('Title').fill('Picnic')
    let isLost = true
    await page.route(`${SUPABASE_URL}/rest/v1/rpc/save_item`, async (route) => {
      if (!isLost) return route.fallback()
      isLost = false
      const { payload } = route.request().postDataJSON() as {
        payload: { id: string; reminders: object[] }
      }
      const sample = tables.items[0]
      if (!sample) throw new Error('No sample item')
      const { reminders, ...fields } = payload
      tables.items.push({ ...sample, ...fields })
      tables.reminders.push(
        ...reminders.map((reminder, index) => ({
          ...reminder,
          id: `31000000-0000-4000-8000-00000000000${index}`,
          item_id: payload.id,
        })),
      )
      await route.abort()
    })
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form.getByRole('alert')).toContainText('Check your connection')
    await form.getByLabel('Title').fill('Picnic in the park')
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form).toHaveCount(0)
    expect(tables.items).toHaveLength(count + 1)
    expect(tables.items.at(-1)?.title).toBe('Picnic in the park')
  })
})

test('a new item that another device deleted meanwhile says so', async ({ page }) => {
  const { tables } = await open(page, '/new?date=2026-12-23')
  const form = sheet(page, 'New Event')
  await form.getByLabel('Title').fill('Picnic')
  let isLost = true
  await page.route(`${SUPABASE_URL}/rest/v1/rpc/save_item`, async (route) => {
    if (!isLost) return route.fallback()
    isLost = false
    const { payload } = route.request().postDataJSON() as { payload: { id: string } }
    const sample = tables.items[0]
    if (!sample) throw new Error('No sample item')
    tables.items.push({ ...sample, id: payload.id, deleted_at: '2026-12-23T05:10:00+00:00' })
    await route.abort()
  })
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(form.getByRole('alert')).toContainText('Check your connection')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(form.getByRole('alert')).toContainText('This item was changed or deleted on another device')
  await expect(form.getByLabel('Title')).toHaveValue('Picnic')
})

test('an end at midnight survives a visit to a task calendar', async ({ page }) => {
  const { tables } = await open(page)
  const item = tables.items.find(({ id }) => id === `${ITEM}09`)
  if (!item) throw new Error('No such item')
  item.start_at = '2026-12-29T22:00:00+07:00'
  item.end_at = '2026-12-30T00:00:00+07:00'
  await page.goto(`/items/${ITEM}09/edit`)
  await sheet(page, 'Edit Event').getByRole('switch', { name: 'All-day' }).click()
  await menu(sheet(page, 'Edit Event'), 'Calendar').selectOption({ label: 'Homework' })
  await sheet(page, 'Edit Task').getByRole('switch', { name: 'Time' }).click()
  await menu(sheet(page, 'Edit Task'), 'Calendar').selectOption({ label: 'Exams' })
  const form = sheet(page, 'Edit Event')
  await expectTime(form, 'Ends, time', '00:00')
  await form.getByLabel('Title').fill('Night exam')
  await form.getByRole('button', { name: 'Done' }).click()
  await expect(form).toHaveCount(0)
  const saved = tables.items.find(({ id }) => id === `${ITEM}09`)
  expect(Date.parse(saved?.end_at ?? '')).toBe(Date.parse('2026-12-29T17:00:00Z'))
})

test.describe('editing', () => {
  test('from the list to the details and back', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-29')
    await day(page, 'Tuesday, December 29')
      .getByRole('link', { name: /Mock exam/ })
      .click()
    await expect(page).toHaveURL(`/items/${ITEM}09`)
    await expect(page.getByRole('heading', { name: 'Event Details' })).toBeVisible()
    for (const text of ['Tuesday, Dec 29, 2026', 'from 9:00 to 10:30', 'Hall 4', 'Geography']) {
      await expect(page.getByText(text, { exact: true })).toBeVisible()
    }
    const link = page.getByRole('link', { name: 'https://example.com/exam' })
    await expect(link).toHaveAttribute('rel', /noopener/)

    await openEditSheet(page)
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('Final exam')
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(form).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Final exam' })).toBeVisible()
    // Nothing else changed.
    expect(tables.items.find(({ id }) => id === `${ITEM}09`)).toMatchObject({
      rev: 2,
      start_at: '2026-12-29T09:00:00+07:00',
    })
    expect(tables.reminders).toHaveLength(3)
    await page.getByRole('button', { name: 'December' }).click()
    await expect(page).toHaveURL('/month/2026-12-29')
    await expect(day(page, 'Tuesday, December 29')).toContainText('Final exam')
  })

  test('a second tap while its page still loads does not open it twice', async ({ page }) => {
    const { promise: isReleased, resolve: release } = Promise.withResolvers<undefined>()
    await page.route(/\/assets\/items-.*\.js/, async (route) => {
      await isReleased
      await route.continue()
    })
    await open(page, '/month/2026-12-23')
    await page.getByRole('link', { name: 'Add', exact: true }).evaluate(async (link: HTMLElement) => {
      link.click()
      // As a finger that is quicker than the page
      await new Promise((resolve) => setTimeout(resolve))
      link.click()
    })
    release(undefined)
    const form = sheet(page, 'New Event')
    await form.getByLabel('Title').fill('Picnic')
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form).toHaveCount(0)
    await expect(page).toHaveURL('/month/2026-12-23')
  })

  test('a conflict offers the new version', async ({ page }) => {
    const { tables } = await open(page, `/items/${ITEM}09/edit`)
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('My title')
    const stored = tables.items.find(({ id }) => id === `${ITEM}09`)
    if (!stored) throw new Error('No such item')
    Object.assign(stored, {
      title: 'Their title',
      location: 'Their hall',
      rev: 2,
      updated_at: '2026-12-23T05:10:00+00:00',
    })

    await form.getByRole('button', { name: 'Done' }).click()
    await expect(form.getByRole('alert')).toContainText('changed on another device')
    await expect(form.getByRole('alert')).toContainText('other choices are lost')
    await expect(form.getByLabel('Title')).toHaveValue('My title')
    expect(stored.title).toBe('Their title')
    await form.getByRole('button', { name: 'Load New Version' }).click()
    // What was typed stays, and the message says what that replaces.
    await expect(form.getByRole('alert')).toContainText('with your own text in: Title.')
    await expect(form.getByRole('alert')).toContainText('other device wrote in: Title.')
    await expect(form.getByLabel('Title')).toHaveValue('My title')
    await expect(form.getByLabel('Location')).toHaveValue('Their hall')
    await form.getByLabel('Title').fill('Our title')
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByRole('heading', { name: 'Our title' })).toBeVisible()
  })

  test('an item that became a series elsewhere asks what is meant', async ({ page }) => {
    const { tables, requests } = await open(page, '/month/2026-12-29')
    await day(page, 'Tuesday, December 29').getByRole('link', { name: /Mock exam/ }).click()
    await openEditSheet(page)
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('Only today')
    const stored = tables.items.find(({ id }) => id === `${ITEM}09`)
    if (!stored) throw new Error('No such item')
    Object.assign(stored, {
      rrule: 'FREQ=DAILY',
      rev: 2,
      updated_at: '2026-12-23T05:10:00+00:00',
    })
    await form.getByRole('button', { name: 'Done' }).click()
    await form.getByRole('button', { name: 'Load New Version' }).click()
    await expect(form.getByLabel('Title')).toHaveValue('Only today')

    const scopes = page.getByRole('dialog', { name: 'This is a repeating event.' })
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(scopes.getByRole('button')).toHaveText([
      'Save for This Event Only',
      'Save for All Future Events',
      'Cancel',
    ])
    await scopes.getByRole('button', { name: 'Cancel' }).click()
    await expect(form.getByLabel('Title')).toHaveValue('Only today')
    expect(requests.join()).not.toContain('edit_occurrence')

    await form.getByRole('button', { name: 'Done' }).click()
    await scopes.getByRole('button', { name: 'Save for This Event Only' }).click()
    await expect(form).toHaveCount(0)
    // The page below shows the item that has taken the place of the occurrence.
    await expect(page.getByRole('heading', { name: 'Only today' })).toBeVisible()
    await expect(page.getByText(/Repeats/)).toHaveCount(0)
    const created = tables.items.find(({ title }) => title === 'Only today')
    expect(created).toMatchObject({ rrule: null, start_at: stored.start_at })
    expect(stored).toMatchObject({ title: 'Mock exam', rrule: 'FREQ=DAILY' })
    expect(tables.occurrence_states).toContainEqual({
      item_id: stored.id,
      occurrence_key: String(stored.start_at).slice(0, 10),
      completed_at: null,
      is_cancelled: true,
    })
  })

  for (const status of [200, 500, 409]) {
    test(`nothing can be typed while it is saved: ${status}`, async ({ page }) => {
      const { tables } = await open(page, `/items/${ITEM}09/edit`)
      const form = sheet(page, 'Edit Event')
      const title = form.getByLabel('Title')
      await title.fill('First')
      if (status !== 200) {
        await failSaving(page, status, { code: status === 409 ? 'PT409' : 'XX000', message: 'no' })
      }
      let release: () => void = () => undefined
      const isReleased = new Promise<void>((resolve) => (release = resolve))
      await page.route(`${SUPABASE_URL}/rest/v1/rpc/save_item`, async (route) => {
        if (route.request().method() !== 'OPTIONS') await isReleased
        await route.fallback()
      })
      const isSent = page.waitForRequest(
        (request) => request.url().endsWith('/save_item') && request.method() === 'POST',
      )
      await title.focus()
      await form.getByRole('button', { name: 'Done' }).click()
      await isSent
      await page.keyboard.type(' and more')
      for (const place of [title, form.getByLabel('Notes'), form.getByRole('switch').first()]) {
        await place.click({ force: true })
        await expect(place).not.toBeFocused()
      }
      await page.keyboard.type(' and more')
      await expect(title).toHaveValue('First')
      await expect(form.getByRole('switch', { name: 'All-day' })).not.toBeChecked()

      // Leaving it still asks.
      await form.getByRole('button', { name: 'Cancel' }).click()
      await question(page).getByRole('button', { name: 'Keep Editing' }).click()
      release()
      if (status === 200) {
        await expect(form).toHaveCount(0)
        expect(tables.items.find(({ id }) => id === `${ITEM}09`)).toMatchObject({ title: 'First' })
        return
      }
      await expect(form.getByRole('alert')).not.toBeEmpty()
      await expect(title).toHaveValue('First')
      await title.tap()
      await expect(title).toBeFocused()
      await title.press('End')
      await page.keyboard.type(' and more')
      await expect(title).toHaveValue('First and more')
      await form.getByRole('switch', { name: 'All-day' }).click()
      await expect(form.getByRole('switch', { name: 'All-day' })).toBeChecked()
    })
  }

  test('all-day on and off again keeps every alert', async ({ page }) => {
    const { tables } = await open(page)
    const minutes = [45, 120, 2160]
    tables.reminders = minutes.map((minutes_before) => ({
      id: `30000000-0000-4000-8000-00000000${minutes_before + 1000}`,
      item_id: `${ITEM}09`,
      type: 'relative',
      minutes_before,
      days_before: null,
      at_time: null,
      remind_at: null,
    }))
    const getAlerts = () =>
      tables.reminders
        .map((reminder) => {
          const { type, minutes_before, days_before, at_time } = reminder as unknown as Reminder
          return `${type} ${minutes_before ?? days_before} ${at_time ?? ''}`.trim()
        })
        .sort()
    await page.goto(`/items/${ITEM}09/edit`)
    const form = sheet(page, 'Edit Event')
    const allDay = form.getByRole('switch', { name: 'All-day' })
    await allDay.click()
    await expect(chosen(form, 'Alert')).toHaveText('On the day (9:00)')
    await allDay.click()
    await form.getByLabel('Title').fill('Final exam')
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(form).toHaveCount(0)
    expect(getAlerts()).toEqual(['relative 120', 'relative 2160', 'relative 45'])

    // Done and Edit are at the same place. The second tap of a double tap does nothing there.
    await expect(page.locator('[data-ghost]')).toHaveCount(0)
    // Saved as all-day, they are converted instead of dropped.
    await openEditSheet(page)
    await allDay.click()
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(form).toHaveCount(0)
    expect(getAlerts()[0]).toBe('all_day 0 09:00')
    expect(getAlerts().every((alert) => alert.startsWith('all_day'))).toBe(true)
  })

  test('a task that was just completed can be edited', async ({ page }) => {
    const { tables } = await open(page)
    await day(page, 'Wednesday, December 23').getByRole('link', { name: /Essay/ }).click()
    await expect(page.getByRole('heading', { name: 'Task Details' })).toBeVisible()
    // The form opens and saves while the reading after the completion hangs.
    await page.route(`${SUPABASE_URL}/rest/v1/**`, (route) =>
      route.request().method() === 'GET' && !route.request().url().includes('=eq.')
        ? new Promise<void>(() => undefined)
        : route.fallback(),
    )
    await page.getByRole('checkbox', { name: 'Completed: Essay' }).last().click()
    await openEditSheet(page)
    const form = sheet(page, 'Edit Task')
    await form.getByLabel('Notes').fill('Two pages')
    await form.getByRole('button', { name: 'Done' }).click()
    // Closed without waiting, and the new text is there.
    await expect(form).toHaveCount(0)
    await expect(page.getByText('Two pages')).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Completed: Essay' }).last()).toBeChecked()
    expect(tables.items.find(({ title }) => title === 'Essay')?.notes).toBe('Two pages')
  })

  test('closing the window asks only while something would be lost', async ({ page }) => {
    await open(page, `/items/${ITEM}09/edit`)
    const form = sheet(page, 'Edit Event')
    const isAsked = () =>
      page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
    await expect(form.getByLabel('Title')).toHaveValue('Mock exam')
    expect(await isAsked()).toBe(false)
    await form.getByLabel('Title').fill('My title')
    await expect.poll(isAsked).toBe(true)
    await form.getByLabel('Title').fill('Mock exam')
    await expect.poll(isAsked).toBe(false)
  })

  test('without the settings, the form offers to load them again', async ({ page }) => {
    let fails = true
    await open(page)
    await page.route(`${SUPABASE_URL}/rest/v1/user_settings*`, (route) =>
      fails
        ? route.fulfill({
            status: 403,
            json: { code: '42501', message: 'no' },
            headers: { 'access-control-allow-origin': '*' },
          })
        : route.fallback(),
    )
    await page.goto(`/items/${ITEM}09/edit`)
    const form = sheet(page, 'Edit')
    const retry = form.getByRole('button', { name: 'Retry' })
    await expect(retry).toBeVisible()
    await expect(form.getByText('no longer exists')).toHaveCount(0)
    fails = false
    await retry.click()
    await expect(sheet(page, 'Edit Event').getByLabel('Title')).toHaveValue('Mock exam')
  })

  test('a kept address that is wrong says so in the new version', async ({ page }) => {
    const { tables } = await open(page, `/items/${ITEM}09/edit`)
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('My title')
    await failSaving(page, 409, { code: 'PT409', message: 'no' })
    const stored = tables.items.find(({ id }) => id === `${ITEM}09`)
    if (!stored) throw new Error('No such item')
    Object.assign(stored, { title: 'Their title', rev: 2 })
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(form.getByRole('alert')).toContainText('changed on another device')
    await form.getByLabel('URL').fill('not an address')
    await form.getByRole('button', { name: 'Load New Version' }).click()
    await expect(form.getByText('with your own text in')).toBeVisible()
    await expect(form.getByRole('button', { name: 'Done' })).toBeDisabled()
    await expect(form.getByText('This is not a web address.')).toBeVisible()
  })

  test('an item that is gone cannot be saved', async ({ page }) => {
    const { tables } = await open(page, `/items/${ITEM}09/edit`)
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('My title')
    tables.items = tables.items.filter(({ id }) => id !== `${ITEM}09`)
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(form.getByRole('alert')).toContainText('was changed or deleted on another device')
    await expect(form.getByLabel('Title')).toHaveValue('My title')
  })

  test('changes are not lost without a question', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    const add = page.getByRole('link', { name: 'Add', exact: true })
    await add.click()
    const form = sheet(page, 'New Event')
    await form.getByRole('button', { name: 'Cancel' }).click()
    await expect(form).toHaveCount(0)

    await add.click()
    await form.getByLabel('Title').fill('Picnic')
    await form.getByRole('button', { name: 'Cancel' }).click()
    await question(page).getByRole('button', { name: 'Keep Editing' }).click()
    await expect(form.getByLabel('Title')).toHaveValue('Picnic')

    await page.goBack()
    await expect(question(page)).toBeVisible()
    await expect(page).toHaveURL(/\/new/)
    await question(page).getByRole('button', { name: 'Discard Changes' }).click()
    await expect(form).toHaveCount(0)
    await expect(page).toHaveURL('/month/2026-12-29')
  })
})

test('a tapped notification does not throw away what was typed', async ({ page }) => {
  await open(page, '/new')
  const form = sheet(page, 'New Event')
  await form.getByLabel('Title').fill('Picnic')
  const tapNotification = () =>
    page.evaluate((path) => {
      // What the service worker sends
      const data = { type: 'OPEN_PATH', path }
      navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data }))
    }, `/items/${ITEM}09`)
  await tapNotification()
  await question(page).getByRole('button', { name: 'Keep Editing' }).click()
  await expect(form.getByLabel('Title')).toHaveValue('Picnic')
  await tapNotification()
  await question(page).getByRole('button', { name: 'Discard Changes' }).click()
  await expect(page).toHaveURL(`/items/${ITEM}09`)
  await expect(page.getByRole('heading', { name: 'Mock exam' })).toBeVisible()
})

test.describe('details', () => {
  test('deleting can be undone', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-14')
    const list = day(page, 'Monday, December 14')
    await list.getByRole('link', { name: /Chemistry/ }).click()
    await page.getByRole('button', { name: 'Delete Event' }).click()
    await question(page).getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: 'Delete Event' }).click()
    await question(page).getByRole('button', { name: 'Delete Event' }).click()

    await expect(page).toHaveURL('/month/2026-12-14')
    await expect(list.getByRole('link', { name: /Chemistry/ })).toHaveCount(0)
    expect(tables.items.find(({ id }) => id === `${ITEM}03`)?.deleted_at).not.toBeNull()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(list.getByRole('link', { name: /Chemistry/ })).toBeVisible()
    await expect(page.getByText('Deleted', { exact: true })).toHaveCount(0)
  })

  test('deleting closes only the own page', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-14')
    await day(page, 'Monday, December 14')
      .getByRole('link', { name: /Chemistry/ })
      .click()
    let answer: () => void = () => undefined
    const answered = new Promise<void>((resolve) => {
      answer = resolve
    })
    await page.route(`${SUPABASE_URL}/rest/v1/rpc/set_item_deleted`, async (route) => {
      await answered
      await route.fallback()
    })
    await page.getByRole('button', { name: 'Delete Event' }).click()
    await question(page).getByRole('button', { name: 'Delete Event' }).click()
    // Back and on to search while the answer is on its way
    await page.goBack()
    await page.getByRole('link', { name: 'Search' }).click()
    await expect(page).toHaveURL('/search')
    answer()
    await expect
      .poll(() => tables.items.find(({ id }) => id === `${ITEM}03`)?.deleted_at)
      .not.toBeNull()
    // One of the notice, one for screen readers
    await expect(
      page.getByText('Deleted', { exact: true }).filter({ visible: true }),
    ).not.toHaveCount(0)
    await expect(page).toHaveURL('/search')
  })

  test('only web addresses become links', async ({ page }) => {
    const { tables } = await open(page)
    const item = tables.items.find(({ id }) => id === `${ITEM}09`)
    if (!item) throw new Error('No such item')
    item.url = 'javascript:alert(1)'
    await page.goto(`/items/${ITEM}09`)
    await expect(page.getByText('javascript:alert(1)')).toBeVisible()
    await expect(page.getByRole('link', { name: 'javascript:alert(1)' })).toHaveCount(0)
    await expect(page.locator('a[href^="javascript"]')).toHaveCount(0)
  })

  test('a task can be completed', async ({ page }) => {
    await open(page)
    await day(page, 'Wednesday, December 23').getByRole('link', { name: /Essay/ }).click()
    await expect(page.getByRole('heading', { name: 'Task Details' })).toBeVisible()
    const circle = page.getByRole('checkbox', { name: 'Completed: Essay' }).last()
    await circle.click()
    await expect(circle).toBeChecked()
    await page.getByRole('button', { name: 'December' }).click()
    await expect(page.getByRole('checkbox', { name: 'Completed: Essay' })).toBeChecked()
  })

  test('an unknown item says so, also in the form', async ({ page }) => {
    await open(page, `/items/${ITEM}99`)
    await expect(page.getByText('This item no longer exists.')).toBeVisible()
    await page.goto(`/items/${ITEM}99/edit`)
    await expect(sheet(page, 'Edit').getByText('This item no longer exists.')).toBeVisible()
  })

  test('blocks and labels of the other views open the details', async ({ page }) => {
    await open(page, '/day/2026-12-29')
    await page.getByRole('link', { name: /Rowing/ }).click()
    await expect(page).toHaveURL(`/items/${ITEM}10`)
    await page.goBack()
    await page.setViewportSize({ width: 874, height: 402 })
    await page.goto('/day/2026-12-29')
    await page.getByRole('link', { name: /Mock exam/ }).click()
    await expect(page).toHaveURL(`/items/${ITEM}09`)
  })
})

test.describe('small and wide screens', () => {
  for (const [width, height] of [
    [320, 568],
    [874, 402],
  ] as const) {
    test(`an event can be added at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      const { tables } = await open(page, '/new?date=2026-12-23')
      const form = sheet(page, 'New Event')
      await form.getByLabel('Title').fill('Picnic')
      await form.getByRole('button', { name: /^Starts:/ }).click()
      await form.getByRole('button', { name: /December 25, 2026/ }).click()
      const overflow = await form.evaluate((element) =>
        [...element.querySelectorAll('main, main *')]
          .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5)
          .map((e) => e.outerHTML.slice(0, 100)),
      )
      expect(overflow).toEqual([])
      await form.getByLabel('Notes').fill('Bring a hat')
      await form.getByRole('button', { name: 'Add' }).click()
      await expect(form).toHaveCount(0)
      expect(tables.items.at(-1)).toMatchObject({ title: 'Picnic', notes: 'Bring a hat' })
    })
  }

  test('no field makes iOS zoom in', async ({ page }) => {
    for (const path of ['/new', '/search', '/calendars/new']) {
      await open(page, path)
      const fields = page.locator('input, select, textarea')
      await expect(fields.first()).toBeAttached()
      const sizes = await fields.evaluateAll((all) =>
        all.map((field) => parseFloat(getComputedStyle(field).fontSize)),
      )
      expect(Math.min(...sizes), path).toBeGreaterThanOrEqual(16)
    }
  })
})

test('a refused save says so', async ({ page }) => {
  await open(page, '/new')
  await failSaving(page, 400, { code: '23514', message: 'no' })
  const form = sheet(page, 'New Event')
  await form.getByLabel('Title').fill('Picnic')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(form.getByRole('alert')).toHaveText('The item could not be saved.')
  await expect(form.getByRole('button', { name: 'Add' })).toBeEnabled()
})

test.describe('search', () => {
  const search = (page: Page) => page.getByRole('searchbox', { name: 'Search' })

  test('finds Thai text, notes and tasks without a date', async ({ page }) => {
    await open(page)
    await page.getByRole('link', { name: 'Search' }).click()
    await expect(search(page)).toBeFocused()
    await search(page).fill('นักศึกษา')
    await expect(page.getByRole('link', { name: /ปฐมนิเทศ/ })).toBeVisible()
    await search(page).fill('เครื่องคิดเลข')
    await expect(page.getByRole('link', { name: /Mock exam/ })).toBeVisible()
    await search(page).fill('SOMEday')
    await expect(page.getByRole('region', { name: 'No Date' })).toContainText('Someday')
    // Its calendar is hidden.
    await search(page).fill('secret')
    await expect(page.getByText('No Results')).toBeVisible()

    await search(page).fill('mock')
    await page.getByRole('link', { name: /Mock exam/ }).click()
    await expect(page).toHaveURL(`/items/${ITEM}09`)
    await page.getByRole('button', { name: 'Search' }).click()
    await expect(search(page)).toHaveValue('mock')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page).toHaveURL('/')
  })

  test('shows what comes next before what is over', async ({ page }) => {
    await open(page, '/search')
    await search(page).fill('r')
    await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Wednesday — Dec 23')
    const headings = await page.getByRole('heading', { level: 2 }).allTextContents()
    expect(headings.indexOf('Earlier')).toBeGreaterThan(1)
  })
})
