import { expect, test, type Locator, type Page } from '@playwright/test'
import { createSampleData, type ItemRow, type Tables } from './sampleData.ts'
import { editOccurrence } from './series.ts'
import { openEditSheet } from './sheets.ts'
import { loseAnswer, mockSupabase, startSignedIn, SUPABASE_URL } from './supabase.ts'
import { chooseTime } from './timeWheel.ts'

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

const ITEM = '20000000-0000-4000-8000-0000000000'
/** An event on Wednesdays and Saturdays from December 2 */
const GARDEN = `${ITEM}01`
/** A task on every day from December 20 to 27. The one of December 22 is completed. */
const READING = `${ITEM}08`
const COMPLETED_AT = '2026-12-22T05:00:00+00:00'

async function open(page: Page, path = '/') {
  const tables = createSampleData()
  Object.assign(getItem(tables, READING), {
    start_date: '2026-12-20',
    end_date: '2026-12-20',
    rrule: 'FREQ=DAILY;UNTIL=20261227',
  })
  tables.occurrence_states = [
    {
      item_id: READING,
      occurrence_key: '2026-12-22',
      completed_at: COMPLETED_AT,
      is_cancelled: false,
    },
  ]
  const requests = await mockSupabase(page, tables)
  await page.goto(path)
  return { tables, requests }
}

function getItem(tables: Tables, id: string): ItemRow {
  const item = tables.items.find((other) => other.id === id)
  if (!item) throw new Error('No such item')
  return item
}
const findTitle = (tables: Tables, title: string) =>
  tables.items.filter((item) => item.title === title)

const sheet = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const day = (page: Page, name: string) => page.getByRole('main', { name })
const menu = (within: Locator, name: string) => within.getByRole('combobox', { name, exact: true })
const weekday = (form: Locator, name: string) => form.getByRole('button', { name, exact: true })
const scopes = (page: Page, kind = 'event') =>
  page.getByRole('dialog', { name: `This is a repeating ${kind}.`, exact: true })
const deletion = (page: Page, kind = 'event') =>
  page.getByRole('dialog', {
    name: `Are you sure you want to delete this ${kind}? This is a repeating ${kind}.`,
    exact: true,
  })
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

const ELSEWHERE_AT = '2026-12-23T05:10:00+00:00'
const changeElsewhere = (item: ItemRow, change: Partial<ItemRow>) =>
  Object.assign(
    item,
    { rev: item.rev + 1, updated_at: ELSEWHERE_AT, rev_changed_at: ELSEWHERE_AT },
    change,
  )

/** From the list of a day to the form of the occurrence */
async function edit(page: Page, dayName: string, title: string) {
  await day(page, dayName).getByRole('link', { name: title }).click()
  await openEditSheet(page)
}

const getChosenDays = (form: Locator) =>
  form
    .getByRole('group', { name: 'Repeat on' })
    .getByRole('button', { pressed: true })
    .evaluateAll((all) => all.map((button) => button.getAttribute('aria-label')))

test.describe('the rows of the form', () => {
  for (const [label, rrule] of [
    ['Never', null],
    ['Every Day', 'FREQ=DAILY'],
    ['Every Week', 'FREQ=WEEKLY;BYDAY=WE'],
    ['Every 2 Weeks', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=WE'],
    ['Every Month', 'FREQ=MONTHLY'],
    ['Every Year', 'FREQ=YEARLY'],
  ] as const) {
    test(`adding: ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/new?date=2026-12-23')
      const form = sheet(page, 'New Event')
      await form.getByLabel('Title').fill('Swimming')
      await menu(form, 'Repeat').selectOption({ label })
      await expect(menu(form, 'End Repeat')).toHaveCount(rrule === null ? 0 : 1)
      await expect(form.getByRole('group', { name: 'Repeat on' })).toHaveCount(
        label.includes('Week') ? 1 : 0,
      )
      await form.getByRole('button', { name: 'Add' }).click()
      // Something new asks nothing.
      await expect(form).toHaveCount(0)
      expect(findTitle(tables, 'Swimming')).toMatchObject([{ rrule }])
    })
  }

  test('several weekdays and an end', async ({ page }) => {
    const { tables } = await open(page, '/new?date=2026-12-23')
    const form = sheet(page, 'New Event')
    await form.getByLabel('Title').fill('Swimming')
    await menu(form, 'Repeat').selectOption({ label: 'Every Week' })
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const buttons = form.getByRole('group', { name: 'Repeat on' }).getByRole('button')
    expect(
      await buttons.evaluateAll((all) => all.map((button) => button.getAttribute('aria-label'))),
    ).toEqual(names)
    for (const button of await buttons.all()) {
      const box = await button.boundingBox()
      expect(box?.height).toBeGreaterThanOrEqual(44)
      expect(box?.width).toBeGreaterThanOrEqual(44)
    }
    // The day of the start always stays.
    await expect(weekday(form, 'Wednesday')).toHaveAttribute('aria-disabled', 'true')
    await weekday(form, 'Wednesday').click({ force: true })
    await weekday(form, 'Monday').click()
    await weekday(form, 'Friday').click()
    await weekday(form, 'Friday').click()
    await expect.poll(() => getChosenDays(form)).toEqual(['Monday', 'Wednesday'])

    await menu(form, 'End Repeat').selectOption({ label: 'On Date' })
    const end = form.getByRole('button', { name: /^End Date:/ })
    await expect(end).toHaveText('Jan 20, 2027')
    await end.click()
    await form.getByRole('button', { name: /January 4, 2027/ }).click()
    await expect(end).toHaveText('Jan 4, 2027')
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form).toHaveCount(0)
    expect(findTitle(tables, 'Swimming')).toMatchObject([
      { rrule: 'FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270104' },
    ])

    // The last date is included.
    await page.goto('/month/2027-01-04')
    await day(page, 'Monday, January 4').getByRole('link', { name: /Swimming/ }).click()
    await expect(
      page.getByText('Repeats every week on Mon and Wed until Mon, Jan 4, 2027'),
    ).toBeVisible()
  })

  test('an end before the start, and taking the end away', async ({ page }) => {
    const { tables } = await open(page, '/new?date=2026-12-23')
    const form = sheet(page, 'New Event')
    await form.getByLabel('Title').fill('Swimming')
    await menu(form, 'Repeat').selectOption({ label: 'Every Day' })
    await menu(form, 'End Repeat').selectOption({ label: 'On Date' })
    await form.getByRole('button', { name: /^End Date:/ }).click()
    await form.getByRole('button', { name: /December 22, 2026/ }).click()
    await expect(form.getByText('The repeating must not end before the start.')).toBeVisible()
    await expect(form.getByRole('button', { name: 'Add' })).toBeDisabled()
    await menu(form, 'End Repeat').selectOption({ label: 'Never' })
    await expect(form.getByRole('button', { name: /^End Date:/ })).toHaveCount(0)
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form).toHaveCount(0)
    expect(findTitle(tables, 'Swimming')).toMatchObject([{ rrule: 'FREQ=DAILY' }])
  })

  test('the weekdays move with the start', async ({ page }) => {
    await open(page, '/new?date=2026-12-21')
    const form = sheet(page, 'New Event')
    await menu(form, 'Repeat').selectOption({ label: 'Every Week' })
    await weekday(form, 'Wednesday').click()
    await form.getByRole('button', { name: /^Starts: / }).click()
    await form.getByRole('button', { name: /December 22, 2026/ }).click()
    await expect.poll(() => getChosenDays(form)).toEqual(['Tuesday', 'Thursday'])
  })

  test('an end that the start pushes along comes back with it', async ({ page }) => {
    const { tables } = await open(page, '/new?date=2026-12-21')
    const form = sheet(page, 'New Event')
    await form.getByLabel('Title').fill('Swimming')
    await menu(form, 'Repeat').selectOption({ label: 'Every Day' })
    await menu(form, 'End Repeat').selectOption({ label: 'On Date' })
    const end = form.getByRole('button', { name: /^End Date:/ })
    await expect(end).toHaveText('Dec 28, 2026')
    await form.getByRole('button', { name: /^Starts: / }).click()
    await form.getByRole('button', { name: /December 30, 2026/ }).click()
    await expect(end).toHaveText('Dec 30, 2026')
    await form.getByRole('button', { name: /December 22, 2026/ }).click()
    await expect(end).toHaveText('Dec 28, 2026')
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form).toHaveCount(0)
    expect(findTitle(tables, 'Swimming')).toMatchObject([{ rrule: 'FREQ=DAILY;UNTIL=20261228' }])
  })

  test('days that not every month or year has', async ({ page }) => {
    await open(page, '/new?date=2026-12-31')
    const form = sheet(page, 'New Event')
    await menu(form, 'Repeat').selectOption({ label: 'Every Month' })
    await expect(form.getByText('Months without day 31 are skipped.')).toBeVisible()
    await menu(form, 'Repeat').selectOption({ label: 'Every Year' })
    await expect(form.getByText(/are skipped/)).toHaveCount(0)
  })

  test('a task without a date cannot repeat', async ({ page }) => {
    const { tables } = await open(page, '/new?date=2026-12-23')
    await menu(sheet(page, 'New Event'), 'Calendar').selectOption({ label: 'Homework' })
    const form = sheet(page, 'New Task')
    await form.getByLabel('Title').fill('Swimming')
    await menu(form, 'Repeat').selectOption({ label: 'Every Week' })
    await form.getByRole('switch', { name: 'Date' }).click()
    await expect(menu(form, 'Repeat')).toBeDisabled()
    await expect(menu(form, 'Repeat')).toHaveValue('never')
    await expect(form.getByRole('group', { name: 'Repeat on' })).toHaveCount(0)
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form).toHaveCount(0)
    expect(findTitle(tables, 'Swimming')).toMatchObject([{ rrule: null, start_date: null }])
  })

  test('everything fits on a small screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await open(page, '/new?date=2026-12-23')
    const form = sheet(page, 'New Event')
    await menu(form, 'Repeat').selectOption({ label: 'Every 2 Weeks' })
    await menu(form, 'End Repeat').selectOption({ label: 'On Date' })
    await form.getByRole('button', { name: /^End Date:/ }).click()
    await expect(page.locator('[data-ghost]')).toHaveCount(0)
    const overflow = await form.evaluate((element) =>
      [...element.querySelectorAll('main, main *')]
        .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5)
        .map((e) => e.outerHTML.slice(0, 100)),
    )
    expect(overflow).toEqual([])
    const sizes = await form
      .locator('input, select, textarea')
      .evaluateAll((all) => all.map((field) => parseFloat(getComputedStyle(field).fontSize)))
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16)
  })
})

test.describe('editing', () => {
  test('an item becomes a series without a question, and none again', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-29')
    await edit(page, 'Tuesday, December 29', 'Mock exam')
    const form = sheet(page, 'Edit Event')
    await menu(form, 'Repeat').selectOption({ label: 'Every Week' })
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(form).toHaveCount(0)
    await expect(page.getByText('Repeats every week', { exact: true })).toBeVisible()
    expect(getItem(tables, `${ITEM}09`).rrule).toBe('FREQ=WEEKLY;BYDAY=TU')

    await expect(page.locator('[data-ghost]')).toHaveCount(0)
    await openEditSheet(page)
    await menu(form, 'Repeat').selectOption({ label: 'Never' })
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(scopes(page).getByRole('button')).toHaveText([
      'Save for All Future Events',
      'Cancel',
    ])
    await scopes(page).getByRole('button', { name: 'Save for All Future Events' }).click()
    await expect(form).toHaveCount(0)
    await expect(page.getByText(/Repeats/)).toHaveCount(0)
    expect(getItem(tables, `${ITEM}09`).rrule).toBeNull()
  })

  test('nothing changed asks nothing', async ({ page }) => {
    const { requests } = await open(page, '/month/2026-12-26')
    await edit(page, 'Saturday, December 26', 'Garden club')
    const form = sheet(page, 'Edit Event')
    await expect(page).toHaveURL(`/items/${GARDEN}/edit?occurrence=2026-12-26`)
    await expect(form.getByRole('button', { name: 'Starts: Dec 26, 2026' })).toBeVisible()
    await expect.poll(() => getChosenDays(form)).toEqual(['Wednesday', 'Saturday'])
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(form).toHaveCount(0)
    await expect(page).toHaveURL(`/items/${GARDEN}?occurrence=2026-12-26`)
    expect(requests.join()).not.toMatch(/save_item|edit_occurrence/)
  })

  test('a middle one alone gets another day', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-26')
    await edit(page, 'Saturday, December 26', 'Garden club')
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('Garden party')
    await form.getByRole('button', { name: /^Starts: / }).click()
    await form.getByRole('button', { name: /December 27, 2026/ }).click()
    await form.getByRole('button', { name: 'Done' }).click()
    await scopes(page).getByRole('button', { name: 'Save for This Event Only' }).click()
    await expect(form).toHaveCount(0)

    await expect(heading(page, 'Garden party')).toBeVisible()
    await expect(page.getByText('Sunday, Dec 27, 2026')).toBeVisible()
    const [created] = findTitle(tables, 'Garden party')
    expect(created).toMatchObject({ rrule: null, start_date: '2026-12-27' })
    expect(getItem(tables, GARDEN)).toMatchObject({
      title: 'Garden club',
      rrule: 'FREQ=WEEKLY;BYDAY=WE,SA',
      start_date: '2026-12-02',
    })
    // The address is the one of the new item, also after a reload, and Back leads to the same day.
    await expect(page).toHaveURL(`/items/${created?.id ?? ''}`)
    await page.reload()
    await expect(heading(page, 'Garden party')).toBeVisible()
    await page.getByRole('button', { name: 'December' }).click()
    await expect(page).toHaveURL('/month/2026-12-26')
    await expect(day(page, 'Saturday, December 26').getByRole('link', { name: /Garden/ })).toHaveCount(
      0,
    )
    await page.goto('/month/2026-12-27')
    await expect(
      day(page, 'Sunday, December 27').getByRole('link', { name: /Garden party/ }),
    ).toHaveCount(1)
  })

  test('a middle one and all later ones', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-26')
    await edit(page, 'Saturday, December 26', 'Garden club')
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('Garden party')
    await form.getByRole('button', { name: 'Done' }).click()
    await scopes(page).getByRole('button', { name: 'Save for All Future Events' }).click()
    await expect(form).toHaveCount(0)
    await expect(heading(page, 'Garden party')).toBeVisible()
    const [created] = findTitle(tables, 'Garden party')
    expect(created).toMatchObject({ rrule: 'FREQ=WEEKLY;BYDAY=WE,SA', start_date: '2026-12-26' })
    expect(getItem(tables, GARDEN).rrule).toBe('FREQ=WEEKLY;BYDAY=WE,SA;UNTIL=20261225')
    await expect(page).toHaveURL(`/items/${created?.id ?? ''}?occurrence=2026-12-26`)

    await page.goBack()
    await expect(page).toHaveURL('/month/2026-12-26')
    await expect(day(page, 'Saturday, December 26').getByRole('link', { name: /Garden/ })).toHaveText(
      [/Garden party/],
    )
    // The form that was closed goes on to the new item too.
    await page.goForward()
    await expect(heading(page, 'Garden party')).toBeVisible()
    await page.goForward()
    await expect(form.getByLabel('Title')).toHaveValue('Garden party')
  })

  test('the first one', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-02')
    const count = tables.items.length
    await edit(page, 'Wednesday, December 2', 'Garden club')
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('Garden party')
    await form.getByRole('button', { name: 'Done' }).click()
    await scopes(page).getByRole('button', { name: 'Save for All Future Events' }).click()
    await expect(form).toHaveCount(0)
    // The item itself changes.
    expect(tables.items).toHaveLength(count)
    expect(getItem(tables, GARDEN).title).toBe('Garden party')

    await expect(page.locator('[data-ghost]')).toHaveCount(0)
    await openEditSheet(page)
    await form.getByLabel('Title').fill('First meeting')
    await form.getByRole('button', { name: 'Done' }).click()
    await scopes(page).getByRole('button', { name: 'Save for This Event Only' }).click()
    await expect(form).toHaveCount(0)
    await expect(heading(page, 'First meeting')).toBeVisible()
    expect(findTitle(tables, 'First meeting')).toMatchObject([{ rrule: null }])
    expect(getItem(tables, GARDEN)).toMatchObject({ title: 'Garden party', deleted_at: null })
  })

  for (const [label, keys] of [
    ['Save for This Task Only', ['single']],
    ['Save for All Future Tasks', ['2026-12-22']],
  ] as const) {
    test(`a completed one stays completed: ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-22')
      await edit(page, 'Tuesday, December 22', 'Reading')
      const form = sheet(page, 'Edit Task')
      await form.getByLabel('Title').fill('Chapter 3')
      await form.getByRole('button', { name: 'Done' }).click()
      await scopes(page, 'task').getByRole('button', { name: label }).click()
      await expect(form).toHaveCount(0)
      const circle = page.getByRole('checkbox', { name: 'Completed: Chapter 3' }).last()
      await expect(circle).toBeChecked()
      const [created] = findTitle(tables, 'Chapter 3')
      const states = tables.occurrence_states.filter(({ item_id }) => item_id === created?.id)
      expect(states).toEqual(
        keys.map((occurrence_key) => ({
          item_id: created?.id,
          occurrence_key,
          completed_at: COMPLETED_AT,
          is_cancelled: false,
        })),
      )
    })
  }

  for (const label of ['Save for This Task Only', 'Save for All Future Tasks']) {
    test(`the last one: ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-27')
      await edit(page, 'Sunday, December 27', 'Reading')
      const form = sheet(page, 'Edit Task')
      await form.getByLabel('Title').fill('The end')
      await form.getByRole('button', { name: 'Done' }).click()
      await scopes(page, 'task').getByRole('button', { name: label }).click()
      await expect(form).toHaveCount(0)
      await expect(heading(page, 'The end')).toBeVisible()
      expect(findTitle(tables, 'The end')).toHaveLength(1)
      await page.getByRole('button', { name: 'December' }).click()
      await expect(day(page, 'Sunday, December 27').getByRole('link', { name: /The end/ })).toHaveCount(1)
      await expect(day(page, 'Sunday, December 27').getByRole('link', { name: /Reading/ })).toHaveCount(0)
    })
  }

  test('Cancel keeps everything, and the focus', async ({ page }) => {
    const { requests } = await open(page, '/month/2026-12-26')
    await edit(page, 'Saturday, December 26', 'Garden club')
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('Garden party')
    const done = form.getByRole('button', { name: 'Done' })
    for (const leave of ['button', 'Escape']) {
      await done.click()
      await expect(scopes(page)).toBeVisible()
      if (leave === 'button') await scopes(page).getByRole('button', { name: 'Cancel' }).click()
      else await page.keyboard.press('Escape')
      await expect(scopes(page)).toHaveCount(0)
      await expect(done).toBeFocused()
      await expect(form.getByLabel('Title')).toHaveValue('Garden party')
    }
    expect(requests.join()).not.toMatch(/save_item|edit_occurrence/)
    // The wheel turns again, and the title can be typed.
    await form.getByLabel('Title').fill('Garden dinner')
    await form.getByRole('switch', { name: 'All-day' }).click()
    await chooseTime(form, 'Starts, time', '18:30')
  })

  test('Back during the question loses nothing without asking', async ({ page }) => {
    await open(page, '/month/2026-12-26')
    await edit(page, 'Saturday, December 26', 'Garden club')
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('Garden party')
    await form.getByRole('button', { name: 'Done' }).click()
    await expect(scopes(page)).toBeVisible()
    await page.goBack()
    const discard = page.getByRole('dialog', { name: /discard your changes/ })
    await discard.getByRole('button', { name: 'Keep Editing' }).click()
    await scopes(page).getByRole('button', { name: 'Cancel' }).click()
    await expect(form.getByLabel('Title')).toHaveValue('Garden party')
  })

  for (const label of ['Save for This Event Only', 'Save for All Future Events']) {
    test(`a failure leaves nothing half done: ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-26')
      const before = structuredClone(tables)
      await edit(page, 'Saturday, December 26', 'Garden club')
      const form = sheet(page, 'Edit Event')
      await form.getByLabel('Title').fill('Garden party')
      await form.getByLabel('Notes').fill('Bring a cake')
      let fails = true
      await page.route(`${SUPABASE_URL}/rest/v1/rpc/edit_occurrence`, (route) =>
        fails ? route.abort() : route.fallback(),
      )
      await form.getByRole('button', { name: 'Done' }).click()
      await scopes(page).getByRole('button', { name: label }).click()
      await expect(form.getByRole('alert')).toContainText('Check your connection')
      await expect(form.getByLabel('Title')).toHaveValue('Garden party')
      await expect(form.getByLabel('Notes')).toHaveValue('Bring a cake')
      expect(tables).toEqual(before)
      fails = false
      await form.getByRole('button', { name: 'Done' }).click()
      await scopes(page).getByRole('button', { name: label }).click()
      await expect(form).toHaveCount(0)
      await expect(page.getByText('Bring a cake')).toBeVisible()
      expect(findTitle(tables, 'Garden party')).toHaveLength(1)
    })
  }

  test('a change by another device, and an occurrence that is gone', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-26')
    await edit(page, 'Saturday, December 26', 'Garden club')
    const form = sheet(page, 'Edit Event')
    await form.getByLabel('Title').fill('Garden party')
    changeElsewhere(getItem(tables, GARDEN), { location: 'Greenhouse' })
    await form.getByRole('button', { name: 'Done' }).click()
    await scopes(page).getByRole('button', { name: 'Save for This Event Only' }).click()
    await expect(form.getByRole('alert')).toContainText('changed on another device')
    await form.getByRole('button', { name: 'Load New Version' }).click()
    await expect(form.getByLabel('Location')).toHaveValue('Greenhouse')
    await expect(form.getByLabel('Title')).toHaveValue('Garden party')
    await expect(form.getByRole('button', { name: 'Starts: Dec 26, 2026' })).toBeVisible()

    changeElsewhere(getItem(tables, GARDEN), { rrule: 'FREQ=WEEKLY;BYDAY=WE,SA;UNTIL=20261225' })
    await form.getByRole('button', { name: 'Done' }).click()
    await scopes(page).getByRole('button', { name: 'Save for This Event Only' }).click()
    await expect(form.getByRole('alert')).toContainText('was changed or deleted on another device')
    await expect(form.getByLabel('Title')).toHaveValue('Garden party')
    expect(findTitle(tables, 'Garden party')).toEqual([])
  })

  test('every second week stays together when it moves across Sunday', async ({ page }) => {
    const { tables } = await open(page, '/new?date=2026-12-21')
    const form = sheet(page, 'New Event')
    await form.getByLabel('Title').fill('Swimming')
    await menu(form, 'Repeat').selectOption({ label: 'Every 2 Weeks' })
    await weekday(form, 'Wednesday').click()
    await form.getByRole('button', { name: /^Starts: / }).click()
    await form.getByRole('button', { name: /December 25, 2026/ }).click()
    await expect.poll(() => getChosenDays(form)).toEqual(['Sunday', 'Friday'])
    await form.getByRole('button', { name: 'Add' }).click()
    await expect(form).toHaveCount(0)
    expect(findTitle(tables, 'Swimming')).toMatchObject([
      { rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH' },
    ])
    for (const [date, name, count] of [
      ['2026-12-27', 'Sunday, December 27', 1],
      ['2027-01-03', 'Sunday, January 3', 0],
      ['2027-01-08', 'Friday, January 8', 1],
      ['2027-01-10', 'Sunday, January 10', 1],
    ] as const) {
      await page.goto(`/month/${date}`)
      await expect(day(page, name)).toBeVisible()
      await expect(day(page, name).getByRole('link', { name: /Swimming/ })).toHaveCount(count)
    }
  })

  test('without a date, a series opens at the first one that is left', async ({ page }) => {
    const { tables } = await open(page)
    tables.occurrence_states.push({
      item_id: READING,
      occurrence_key: '2026-12-20',
      completed_at: null,
      is_cancelled: true,
    })
    await page.goto(`/items/${READING}`)
    await expect(heading(page, 'Reading')).toBeVisible()
    await expect(page.getByText('Monday, Dec 21, 2026')).toBeVisible()
    await openEditSheet(page)
    const form = sheet(page, 'Edit Task')
    await form.getByLabel('Title').fill('Chapter 1')
    await form.getByRole('button', { name: 'Done' }).click()
    await scopes(page, 'task').getByRole('button', { name: 'Save for This Task Only' }).click()
    // The page goes on to the item that it has become.
    await expect(form).toHaveCount(0)
    await expect(heading(page, 'Chapter 1')).toBeVisible()
    expect(findTitle(tables, 'Chapter 1')).toMatchObject([{ start_date: '2026-12-21' }])
  })

  test('an occurrence that does not exist says so in the form', async ({ page }) => {
    await open(page, `/items/${GARDEN}/edit?occurrence=2026-12-25`)
    await expect(sheet(page, 'Edit').getByText('This item no longer exists.')).toBeVisible()
  })

  test('what was typed stays when the window gets wide', async ({ page }) => {
    await open(page, `/items/${GARDEN}/edit?occurrence=2026-12-26`)
    await sheet(page, 'Edit Event').getByLabel('Title').fill('Garden party')
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Garden party')
    await page.setViewportSize({ width: 402, height: 874 })
    await expect(sheet(page, 'Edit Event').getByLabel('Title')).toHaveValue('Garden party')
  })

  test('from Tasks', async ({ page }) => {
    const { tables } = await open(page, '/tasks')
    await page.getByRole('link', { name: /Reading/ }).first().click()
    await openEditSheet(page)
    const form = sheet(page, 'Edit Task')
    await form.getByLabel('Title').fill('Chapter 1')
    await form.getByRole('button', { name: 'Done' }).click()
    await scopes(page, 'task').getByRole('button', { name: 'Save for This Task Only' }).click()
    await expect(heading(page, 'Chapter 1')).toBeVisible()
    await page.getByRole('button', { name: 'Tasks', exact: true }).click()
    await expect(page).toHaveURL('/tasks')
    await expect(page.getByRole('link', { name: /Chapter 1/ })).toHaveCount(1)
    expect(findTitle(tables, 'Chapter 1')).toHaveLength(1)
  })
})

test.describe('deleting', () => {
  for (const [label, laterCount] of [
    ['Delete This Event Only', 1],
    ['Delete All Future Events', 0],
  ] as const) {
    test(`${label}, and Undo`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-23')
      const list = day(page, 'Wednesday, December 23')
      await list.getByRole('link', { name: /Garden club/ }).click()
      const remove = page.getByRole('button', { name: 'Delete Event' })
      await remove.click()
      await expect(deletion(page).getByRole('button')).toHaveText([
        'Delete This Event Only',
        'Delete All Future Events',
        'Cancel',
      ])
      await deletion(page).getByRole('button', { name: 'Cancel' }).click()
      await expect(remove).toBeFocused()
      await remove.click()
      await deletion(page).getByRole('button', { name: label }).click()

      await expect(page).toHaveURL('/month/2026-12-23')
      await expect(list.getByRole('link', { name: /Garden club/ })).toHaveCount(0)
      expect(getItem(tables, GARDEN).deleted_at).toBeNull()
      const undo = page.getByRole('button', { name: 'Undo' })
      await expect(undo).toBeVisible()
      // Playwright scrolls the months when it clicks a day while the page is still coming back.
      await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
      await expect(page.locator('[data-ghost]')).toHaveCount(0)
      await page.getByRole('button', { name: /December 26, 2026/ }).click()
      const later = day(page, 'Saturday, December 26').getByRole('link', { name: /Garden club/ })
      await expect(later).toHaveCount(laterCount)
      await undo.click()
      await expect(later).toHaveCount(1)
      await page.getByRole('button', { name: /December 23, 2026/ }).click()
      await expect(list.getByRole('link', { name: /Garden club/ })).toHaveCount(1)
      expect(getItem(tables, GARDEN).rrule).toBe('FREQ=WEEKLY;BYDAY=WE,SA')
    })
  }

  for (const label of ['Delete This Task Only', 'Delete All Future Tasks']) {
    test(`a completed one comes back completed: ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-22')
      const before = structuredClone(tables.occurrence_states)
      const list = day(page, 'Tuesday, December 22')
      await list.getByRole('link', { name: /Reading/ }).click()
      await page.getByRole('button', { name: 'Delete Task' }).click()
      await deletion(page, 'task').getByRole('button', { name: label }).click()
      await expect(list.getByRole('link', { name: /Reading/ })).toHaveCount(0)
      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(list.getByRole('checkbox', { name: 'Completed: Reading' })).toBeChecked()
      expect(tables.occurrence_states).toEqual(before)
    })

    test(`a failure keeps the page open: ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-22')
      const before = structuredClone(tables)
      await day(page, 'Tuesday, December 22').getByRole('link', { name: /Reading/ }).click()
      await page.route(`${SUPABASE_URL}/rest/v1/rpc/delete_occurrence`, (route) => route.abort())
      await page.getByRole('button', { name: 'Delete Task' }).click()
      await deletion(page, 'task').getByRole('button', { name: label }).click()
      await expect(
        page.getByText('The task could not be deleted.').filter({ visible: true }),
      ).not.toHaveCount(0)
      await expect(heading(page, 'Reading')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Delete Task' })).toBeEnabled()
      expect(tables).toEqual(before)
    })
  }

  for (const label of ['Delete This Event Only', 'Delete All Future Events']) {
    for (const canRead of [true, false]) {
      test(`the answer is lost: ${label}, ${canRead ? 'and it looks' : 'nor can it look'}`, async ({
        page,
      }) => {
        const { tables } = await open(page, '/month/2026-12-26')
        const read = () => structuredClone([getItem(tables, GARDEN).rrule, tables.occurrence_states])
        const before = read()
        const list = day(page, 'Saturday, December 26')
        await list.getByRole('link', { name: /Garden club/ }).click()
        const reading = '**/rest/v1/items?*'
        if (!canRead) await page.route(reading, (route) => route.abort())
        await loseAnswer(page, 'delete_occurrence')
        await page.getByRole('button', { name: 'Delete Event' }).click()
        await deletion(page).getByRole('button', { name: label }).click()
        const undo = page.getByRole('button', { name: 'Undo' })
        if (canRead) {
          await expect(page).toHaveURL('/month/2026-12-26')
          await expect(list.getByRole('link', { name: /Garden club/ })).toHaveCount(0)
          expect(read()).not.toEqual(before)
          await undo.click()
          await expect(list.getByRole('link', { name: /Garden club/ })).toHaveCount(1)
        } else {
          await expect(
            page.getByText('The event could not be deleted.').filter({ visible: true }),
          ).not.toHaveCount(0)
          await page.unroute(reading)
          // The list is read again before the user does anything.
          await page.evaluate(() => {
            document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
          })
          await expect(page.getByText('This item no longer exists.')).toBeVisible()
          await page.getByRole('button', { name: 'Retry' }).click()
          await undo.click()
          await expect(heading(page, 'Garden club')).toBeVisible()
        }
        expect(read()).toEqual(before)
      })
    }
  }

  for (const theirs of ['changed', 'deleted'] as const) {
    test(`what another device has ${theirs} already is not deleted here`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-26')
      const list = day(page, 'Saturday, December 26')
      await list.getByRole('link', { name: /Garden club/ }).click()
      const garden = getItem(tables, GARDEN)
      changeElsewhere(garden, {})
      tables.occurrence_states.push({
        item_id: GARDEN,
        occurrence_key: '2026-12-26',
        completed_at: null,
        is_cancelled: true,
      })
      if (theirs === 'changed') {
        const id = '20000000-0000-4000-8000-0000000000ff'
        const date = '2026-12-26'
        tables.items.push({
          ...garden, id, title: 'Theirs', rrule: null, start_date: date, end_date: date,
        })
      }
      const before = structuredClone(tables)
      await page.getByRole('button', { name: 'Delete Event' }).click()
      await deletion(page).getByRole('button', { name: 'Delete This Event Only' }).click()
      await expect(
        page
          .getByText('The event was changed or deleted on another device.')
          .filter({ visible: true }),
      ).not.toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
      expect(tables).toEqual(before)
    })
  }

  const DELETE_URL = `${SUPABASE_URL}/rest/v1/rpc/delete_occurrence`
  const press = (page: Page, name: string) =>
    page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click()
  /** What the server has of the garden club and of what was made of it */
  const readGarden = (tables: Tables) => ({
    items: tables.items
      .filter(({ title }) => title.startsWith('Garden'))
      .map(({ title, rrule, deleted_at }) => [title, rrule, deleted_at !== null]),
    cancelled: tables.occurrence_states.filter(({ is_cancelled }) => is_cancelled),
  })
  /** Opens the one of December 26 and deletes it, but the request does not reach the server. */
  async function deleteOffline(page: Page, label: string) {
    await page.route(DELETE_URL, (route) => route.abort())
    await day(page, 'Saturday, December 26').getByRole('link', { name: /Garden club/ }).click()
    await page.getByRole('button', { name: 'Delete Event' }).click()
    await deletion(page).getByRole('button', { name: label }).click()
    await expect(
      page.getByText('The event could not be deleted.').filter({ visible: true }),
    ).not.toHaveCount(0)
    await page.unroute(DELETE_URL)
  }
  const expectChanged = async (page: Page) => {
    await expect(
      page.getByText('The event was changed or deleted on another device.').filter({ visible: true }),
    ).not.toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  }

  for (const [save, label, scope] of [
    ['Save for This Event Only', 'Delete This Event Only', 'this_only'],
    ['Save for All Future Events', 'Delete All Future Events', 'all_future'],
  ] as const) {
    test(`Retry after an own change does not count it as deleted: ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-26')
      await deleteOffline(page, label)
      await openEditSheet(page)
      const form = sheet(page, 'Edit Event')
      await form.getByLabel('Title').fill('Garden party')
      await form.getByRole('button', { name: 'Done' }).click()
      await scopes(page).getByRole('button', { name: save }).click()
      await expect(heading(page, 'Garden party')).toBeVisible()
      const before = readGarden(tables)
      expect(before.items).toHaveLength(2)
      await press(page, 'Retry')
      await expectChanged(page)
      expect(readGarden(tables)).toEqual(before)
    })

    test(`Retry and Undo after an own change without an answer: ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-26')
      await deleteOffline(page, label)
      await openEditSheet(page)
      const form = sheet(page, 'Edit Event')
      await form.getByLabel('Title').fill('Garden party')
      await loseAnswer(page, 'edit_occurrence')
      await form.getByRole('button', { name: 'Done' }).click()
      await scopes(page).getByRole('button', { name: save }).click()
      await expect(form.getByRole('alert')).toContainText('Check your connection')
      await form.getByRole('button', { name: 'Cancel' }).click()
      await page.getByRole('button', { name: 'Discard Changes' }).click()
      await expect(form).toHaveCount(0)
      // Until the sheet is away, a second click at the same place is a double one.
      await expect(page.locator('[data-ghost]')).toHaveCount(0)
      const before = readGarden(tables)
      expect(before.items).toHaveLength(2)
      await press(page, 'Retry')
      // What the change has made is deleted, and only that comes back.
      const isMadeDeleted = () => findTitle(tables, 'Garden party')[0]?.deleted_at !== null
      await expect.poll(isMadeDeleted).toBe(true)
      await press(page, 'Undo')
      await expect.poll(() => readGarden(tables)).toEqual(before)
    })

    test(`Retry after a change by another device offers no Undo: ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-26')
      await deleteOffline(page, label)
      const garden = getItem(tables, GARDEN)
      editOccurrence(
        tables,
        garden,
        '2026-12-26',
        scope,
        { title: 'Garden of others' },
        `${ITEM}ff`,
        (item) => {
          const time = '2026-12-23T05:10:00.123456+00:00'
          Object.assign(item, { rev: item.rev + 1, rev_changed_at: time, updated_at: time })
        },
      )
      const before = readGarden(tables)
      expect(before.items).toHaveLength(2)
      await press(page, 'Retry')
      await expectChanged(page)
      expect(readGarden(tables)).toEqual(before)
    })

    test(`Undo also when a change had failed before: ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-26')
      const before = readGarden(tables)
      await edit(page, 'Saturday, December 26', 'Garden club')
      const form = sheet(page, 'Edit Event')
      await form.getByLabel('Title').fill('Garden party')
      await page.route('**/rpc/edit_occurrence', (route) => route.abort())
      await form.getByRole('button', { name: 'Done' }).click()
      await scopes(page).getByRole('button', { name: save }).click()
      await expect(form.getByRole('alert')).toContainText('Check your connection')
      await form.getByRole('button', { name: 'Cancel' }).click()
      await page.getByRole('button', { name: 'Discard Changes' }).click()
      await expect(form).toHaveCount(0)
      // Until the sheet is away, a second click at the same place is a double one.
      await expect(page.locator('[data-ghost]')).toHaveCount(0)

      const reading = '**/rest/v1/items?*'
      await loseAnswer(page, 'delete_occurrence')
      // The connection goes away with the request itself.
      await page.route(DELETE_URL, async (route) => {
        await page.route(reading, (other) => other.abort())
        await route.fallback()
      })
      await page.getByRole('button', { name: 'Delete Event' }).click()
      await deletion(page).getByRole('button', { name: label }).click()
      await expect(
        page.getByText('The event could not be deleted.').filter({ visible: true }),
      ).not.toHaveCount(0)
      expect(readGarden(tables)).not.toEqual(before)
      await page.unroute(reading)
      await page.unroute(DELETE_URL)
      await press(page, 'Retry')
      await press(page, 'Undo')
      await expect.poll(() => readGarden(tables)).toEqual(before)
    })
  }

  test('Retry does not count a series that another device has deleted', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-26')
    await deleteOffline(page, 'Delete This Event Only')
    changeElsewhere(getItem(tables, GARDEN), { deleted_at: '2026-12-23T05:10:00+00:00' })
    await press(page, 'Retry')
    await expectChanged(page)
    expect(getItem(tables, GARDEN).deleted_at).not.toBeNull()
  })

  test('Undo also after a lost answer for the only one that was left', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-27')
    const reading = getItem(tables, READING)
    Object.assign(reading, {
      start_date: '2026-12-27',
      end_date: '2026-12-27',
    })
    tables.occurrence_states = []
    await page.reload()
    await day(page, 'Sunday, December 27').getByRole('link', { name: /Reading/ }).click()
    const lists = '**/rest/v1/items?*'
    await page.route(lists, (route) => route.abort())
    await loseAnswer(page, 'delete_occurrence')
    await page.getByRole('button', { name: 'Delete Task' }).click()
    await deletion(page, 'task').getByRole('button', { name: 'Delete This Task Only' }).click()
    await expect(
      page.getByText('The task could not be deleted.').filter({ visible: true }),
    ).not.toHaveCount(0)
    expect(reading.deleted_at).not.toBeNull()
    await page.unroute(lists)
    await press(page, 'Retry')
    await press(page, 'Undo')
    await expect.poll(() => reading.deleted_at).toBeNull()
  })

  test('Undo also after the title of the series changed', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-22')
    const before = structuredClone(tables.occurrence_states)
    const list = day(page, 'Tuesday, December 22')
    await list.getByRole('link', { name: /Reading/ }).click()
    await page.getByRole('button', { name: 'Delete Task' }).click()
    await deletion(page, 'task').getByRole('button', { name: 'Delete This Task Only' }).click()
    await expect(list.getByRole('link', { name: /Reading/ })).toHaveCount(0)
    changeElsewhere(getItem(tables, READING), { title: 'Chapters' })
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(list.getByRole('checkbox', { name: 'Completed: Chapters' })).toBeChecked()
    expect(tables.occurrence_states).toEqual(before)
  })

  test('after a lost answer, only what the page shows is deleted', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-20')
    await edit(page, 'Sunday, December 20', 'Reading')
    const form = sheet(page, 'Edit Task')
    await form.getByRole('button', { name: /^Date: / }).click()
    await form.getByRole('button', { name: /December 19, 2026/ }).click()
    await loseAnswer(page, 'edit_occurrence')
    await form.getByRole('button', { name: 'Done' }).click()
    await scopes(page, 'task').getByRole('button', { name: 'Save for All Future Tasks' }).click()
    await expect(form.getByRole('alert')).toContainText('Check your connection')
    expect(getItem(tables, READING).start_date).toBe('2026-12-19')
    await form.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('button', { name: 'Discard Changes' }).click()
    await expect(form).toHaveCount(0)
    // The next one has moved to the date of this address, and the page says so.
    await expect(page.getByText('Sunday, Dec 20, 2026')).toBeVisible()
    await page.getByRole('button', { name: 'Delete Task' }).click()
    await deletion(page, 'task').getByRole('button', { name: 'Delete This Task Only' }).click()
    await expect(page).toHaveURL('/month/2026-12-20')
    expect(
      tables.occurrence_states.filter(({ is_cancelled }) => is_cancelled),
    ).toMatchObject([{ occurrence_key: '2026-12-20' }])
    await expect(
      day(page, 'Sunday, December 20').getByRole('link', { name: /Reading/ }),
    ).toHaveCount(0)
  })

  test('a version that the user has not seen is not deleted', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-26')
    await day(page, 'Saturday, December 26').getByRole('link', { name: /Garden club/ }).click()
    await page.getByRole('button', { name: 'Delete Event' }).click()
    changeElsewhere(getItem(tables, GARDEN), { title: 'Their title' })
    await deletion(page).getByRole('button', { name: 'Delete All Future Events' }).click()
    await expect(
      page.getByText(/was changed on another device/).filter({ visible: true }),
    ).not.toHaveCount(0)
    expect(getItem(tables, GARDEN).rrule).toBe('FREQ=WEEKLY;BYDAY=WE,SA')
  })

  for (const [save, label, isDeleted] of [
    ['Save for This Event Only', 'Delete This Event Only', true],
    ['Save for All Future Events', 'Delete All Future Events', true],
    ['Save for All Future Events', 'Delete This Event Only', true],
    // The later ones are in another item than this one, so nobody knows what is meant.
    ['Save for This Event Only', 'Delete All Future Events', false],
  ] as const) {
    test(`after a lost answer and an old list: ${save}, ${label}`, async ({ page }) => {
      const { tables } = await open(page, '/month/2026-12-26')
      const list = day(page, 'Saturday, December 26')
      await edit(page, 'Saturday, December 26', 'Garden club')
      const form = sheet(page, 'Edit Event')
      await form.getByLabel('Title').fill('Garden party')
      // Single items can still be read.
      const listUrl = /\/rest\/v1\/items\?(?!.*[?&]id=eq\.)/
      await page.route(listUrl, (route) => route.abort())
      await loseAnswer(page, 'edit_occurrence')
      await form.getByRole('button', { name: 'Done' }).click()
      await scopes(page).getByRole('button', { name: save }).click()
      await expect(form.getByRole('alert')).toContainText('Check your connection')
      await form.getByRole('button', { name: 'Cancel' }).click()
      await page.getByRole('button', { name: 'Discard Changes' }).click()
      await expect(form).toHaveCount(0)
      const readServer = () =>
        structuredClone([
          tables.items.map(({ id, rrule, deleted_at }) => ({ id, rrule, isDeleted: deleted_at !== null })),
          tables.occurrence_states,
        ])
      const before = readServer()

      await page.getByRole('button', { name: 'Delete Event' }).click()
      await deletion(page).getByRole('button', { name: label }).click()
      if (!isDeleted) {
        await expect(
          page.getByText(/was changed on another device/).filter({ visible: true }),
        ).not.toHaveCount(0)
        expect(readServer()).toEqual(before)
        // The page goes on to what the server has.
        await expect(heading(page, 'Garden party')).toBeVisible()
        return
      }
      await expect(page).toHaveURL('/month/2026-12-26')
      await expect(list.getByRole('link', { name: /Garden/ })).toHaveCount(0)
      const [party] = findTitle(tables, 'Garden party')
      if (label === 'Delete This Event Only' && save !== 'Save for This Event Only') {
        expect(tables.occurrence_states).toContainEqual(
          expect.objectContaining({ item_id: party?.id, occurrence_key: '2026-12-26', is_cancelled: true }),
        )
      } else expect(party?.deleted_at).not.toBeNull()
      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(list.getByRole('link', { name: /Garden party/ })).toHaveCount(1)
      await expect(list.getByRole('link', { name: /Garden/ })).toHaveCount(1)
      expect(readServer()).toEqual(before)
    })
  }

  test('an item that becomes a series during the question is not deleted', async ({ page }) => {
    const { tables } = await open(page, `/items/${ITEM}09`)
    const exam = getItem(tables, `${ITEM}09`)
    await page.getByRole('button', { name: 'Delete Event' }).click()
    changeElsewhere(exam, { title: 'Daily exam', rrule: 'FREQ=DAILY' })
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })
    const question = page.getByRole('dialog', {
      name: 'Are you sure you want to delete this event?',
      exact: true,
    })
    // The page behind the question is new already.
    await expect(page.locator('h2')).toHaveText('Daily exam')
    await question.getByRole('button', { name: 'Delete Event' }).click()
    await expect(
      page.getByText(/was changed on another device/).filter({ visible: true }),
    ).not.toHaveCount(0)
    expect(exam.deleted_at).toBeNull()
  })
})
