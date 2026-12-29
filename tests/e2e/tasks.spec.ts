import { expect, test, type Locator, type Page } from '@playwright/test'
import { holdTimers } from './heldTimers.ts'
import { createEmptyData, createItemRow, createSampleData, type Tables } from './sampleData.ts'
import { mockSupabase, startSignedIn, SUPABASE_URL } from './supabase.ts'

/** How long a row stays after a tap on its circle, see useTaskList.ts */
const STAY_MS = 600

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  timezoneId: 'Asia/Bangkok',
  // Requests that pass through a service worker do not reach the mock in WebKit.
  serviceWorkers: 'block',
})

test.beforeEach(async ({ context }) => {
  await startSignedIn(context)
})

const HOMEWORK = '10000000-0000-4000-8000-000000000001'
const PROJECT = '10000000-0000-4000-8000-000000000002'
const HIDDEN = '10000000-0000-4000-8000-00000000000a'
const LONG_THAI = 'ปู่ฎีกาซื้อน้ำผึ้งที่ร้านใกล้โรงเรียนเพื่อทำขนมให้เพื่อนทุกคนในชั้น'

/** In the order of the list */
const ALL = [
  'Lab report',
  'Copy the scores',
  'Quick quiz',
  'Essay',
  'Sort the notes',
  LONG_THAI,
  'Water the plants',
  'Poster',
  'Someday',
]

const allDay = (date: string) => ({ all_day: true, start_date: date, end_date: date })
const at = (date: string, time: string) => ({ start_at: `${date}T${time}:00+07:00` })

/** The sample data with more tasks: Essay (today), Lab report (overdue), Poster and Someday are in it. */
function createTables(): Tables {
  const tables = createSampleData()
  const [category] = tables.categories
  if (!category) throw new Error('No calendars')
  tables.categories.push({
    ...category,
    id: HIDDEN,
    name: 'Choir tasks',
    color: '#FF9500',
    is_visible: false,
    sort_order: 20,
  })
  const add = (id: number, fields: Partial<ReturnType<typeof createItemRow>>) => {
    const row = createItemRow(`50000000-0000-4000-8000-${String(id).padStart(12, '0')}`)
    tables.items.push({ ...row, kind: 'task', category_id: HOMEWORK, ...fields })
  }
  add(1, { title: 'Sort the notes', category_id: HIDDEN, ...allDay('2026-12-23') })
  add(2, { title: 'Copy the scores', category_id: HIDDEN, ...allDay('2026-12-20') })
  add(3, { title: LONG_THAI, course: 'ภาษาไทย', priority: 2, ...at('2026-12-24', '14:00') })
  add(4, {
    title: 'Water the plants',
    category_id: PROJECT,
    course: 'Biology',
    priority: 3,
    ...allDay('2026-12-25'),
    rrule: 'FREQ=DAILY',
  })
  add(5, { title: 'Quick quiz', course: 'biology ', ...at('2026-12-23', '12:02') })
  return tables
}

interface Options {
  path?: string
  tables?: Tables
  /** Ticked rows wait until letLeave() is called. */
  holds?: boolean
}

async function open(page: Page, { path = '/tasks', tables = createTables(), holds = false }: Options = {}) {
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'))
  // After the clock, which has timers of its own.
  if (holds) await holdTimers(page, STAY_MS)
  await mockSupabase(page, tables)
  await page.goto(path)
  return tables
}

const LIVE = ':not([data-ghost], [data-ghost] *)'
const group = (page: Page, name: string) => page.locator(`section[aria-label="${name}"]${LIVE}`)
const rows = (page: Page) => page.locator(`[data-layer] li[data-entry]${LIVE}`)
const row = (page: Page, title: string) => rows(page).filter({ hasText: title })
const circle = (page: Page, title: string) =>
  row(page, title).getByRole('checkbox', { name: `Completed: ${title}` })
const headings = (page: Page) => page.locator(`main h2${LIVE}`)
const titles = (page: Page) =>
  rows(page).evaluateAll((list) => list.map((item) => item.querySelector('.truncate')?.textContent))
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true })
const show = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const menuButton = (page: Page) => page.getByRole('button', { name: /^(Sort and filter|Filter)/ })
const menu = (page: Page) => page.locator(`[role=menu]${LIVE}`)
const unfold = (page: Page, name: string) =>
  menu(page).getByRole('menuitem', { name: new RegExp(`^${name}`) }).click()
const radio = (page: Page, name: string) => menu(page).getByRole('menuitemradio', { name, exact: true })
const check = (page: Page, name: string) =>
  menu(page).getByRole('menuitemcheckbox', { name, exact: true })
const badge = (page: Page) => page.getByRole('link', { name: /^Tasks/ })

async function letLeave(page: Page) {
  expect(await page.evaluate(() => window.fireHeldTimers())).toBeGreaterThan(0)
}

/** Nothing moves any more. */
async function expectRest(page: Page) {
  await expect(page.locator('[data-ghost]')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
}

test.describe('the list', () => {
  test('groups, counts, dates and hidden calendars', async ({ page }) => {
    await open(page)
    await expect(headings(page)).toHaveText([
      /^Overdue, 1 task, 1 in hidden calendars/,
      /^Today, 2 tasks, 1 in hidden calendars/,
      /^This Week, 2 tasks/,
      /^Next Week, 1 task/,
      /^No Date, 1 task/,
    ])
    expect(await titles(page)).toEqual(ALL)
    await expect(row(page, 'Lab report')).toContainText('Homework · overdue Sat')
    await expect(row(page, 'Essay')).toContainText('Homework · 23:30')
    await expect(row(page, LONG_THAI)).toContainText('Homework · Thu 14:00')
    await expect(row(page, 'Poster')).toContainText('Project · Tue 14:00')
    await expect(row(page, 'Someday')).toContainText(/Homework$/)
    await expect(row(page, 'Lab report').getByText('Sat')).toHaveCSS('color', 'rgb(255, 59, 48)')
    await expect(row(page, 'Copy the scores').getByRole('link')).toHaveCSS('opacity', '0.45')
    await expect(row(page, 'Lab report').getByRole('link')).toHaveCSS('opacity', '1')
    // Events only on request
    await expect(page.locator('main').getByText('Mock exam')).toHaveCount(0)
  })

  for (const width of [320, 390]) {
    test(`a long title leaves room for the date at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 568 })
      await open(page)
      const box = await row(page, LONG_THAI).getByText('Thu 14:00').boundingBox()
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width - 19)
      const title = await row(page, LONG_THAI).getByText(LONG_THAI).boundingBox()
      expect(title?.width).toBeGreaterThan(80)
      expect((title?.x ?? 0) + (title?.width ?? 0)).toBeLessThanOrEqual(box?.x ?? 0)
    })
  }

  test('a long list comes in parts', async ({ page }) => {
    const tables = createTables()
    tables.items = Array.from({ length: 130 }, (_, index) => ({
      ...createItemRow(`60000000-0000-4000-8000-${String(index).padStart(12, '0')}`),
      kind: 'task' as const,
      category_id: HOMEWORK,
      title: `Page ${index + 1}`,
    }))
    await open(page, { tables })
    await expect(rows(page)).toHaveCount(100)
    await expect(headings(page)).toHaveText([/^No Date, 130 tasks/])
    await page.getByRole('button', { name: 'Show More' }).click()
    await expect(rows(page)).toHaveCount(130)
    await expect(page.getByRole('button', { name: 'Show More' })).toHaveCount(0)
  })

  test('nothing there, not loaded, and failed', async ({ page }) => {
    const tables = { ...createTables(), items: [] }
    await open(page, { tables })
    await expect(page.getByText('No Tasks', { exact: true })).toBeVisible()
    await show(page, 'Completed').click()
    await expect(page.getByText('No Completed Tasks')).toBeVisible()

    await page.route(`${SUPABASE_URL}/rest/v1/items*`, (route) => route.abort())
    await page.reload()
    await expect(page.getByText('The calendar could not be loaded.')).toBeVisible()
    await expect(page.getByText('No Tasks')).toHaveCount(0)
    await page.unroute(`${SUPABASE_URL}/rest/v1/items*`)
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByText('No Tasks', { exact: true })).toBeVisible()
  })
})

test.describe('completing', () => {
  test('a row stays for a moment, leaves, and Undo brings it back', async ({ page }) => {
    const tables = await open(page, { holds: true })
    await circle(page, 'Essay').click()
    await expect(circle(page, 'Essay')).toBeChecked()
    await expect(page.getByText('Completed', { exact: true }).last()).toBeVisible()
    await expect.poll(() => tables.occurrence_states.length).toBe(2)
    // The answer has come, and the row is still there.
    await expect(row(page, 'Essay')).toHaveCount(1)

    await letLeave(page)
    await expect(row(page, 'Essay')).toHaveCount(0)
    await expect(group(page, 'Today').getByRole('heading')).toHaveText(/^Today, 1 task/)
    await expectRest(page)

    await undo(page).click()
    await expect(row(page, 'Essay')).toHaveCount(1)
    await expect(circle(page, 'Essay')).not.toBeChecked()
    await expect(undo(page)).toHaveCount(0)
    await expect.poll(() => tables.occurrence_states.length).toBe(1)
  })

  test('a row that is tapped back stays', async ({ page }) => {
    const tables = await open(page, { holds: true })
    await circle(page, 'Essay').click()
    await expect(circle(page, 'Essay')).toBeChecked()
    await circle(page, 'Essay').click()
    await expect(circle(page, 'Essay')).not.toBeChecked()
    await expect(undo(page)).toHaveCount(0)
    await letLeave(page)
    await expectRest(page)
    await expect(row(page, 'Essay')).toHaveCount(1)
    await expect.poll(() => tables.occurrence_states.length).toBe(1)
  })

  test('Undo while the row is still there', async ({ page }) => {
    await open(page, { holds: true })
    await circle(page, 'Essay').click()
    await undo(page).click()
    await expect(circle(page, 'Essay')).not.toBeChecked()
    await letLeave(page)
    await expectRest(page)
    await expect(row(page, 'Essay')).toHaveCount(1)
  })

  test('several quick taps leave one by one, and Undo brings back the last one', async ({
    page,
  }) => {
    const tables = await open(page)
    for (const title of ['Lab report', 'Essay', 'Poster']) await circle(page, title).click()
    await expect.poll(() => titles(page)).toEqual([
      'Copy the scores',
      'Quick quiz',
      'Sort the notes',
      LONG_THAI,
      'Water the plants',
      'Someday',
    ])
    // The group is gone with its only task.
    await expect(group(page, 'Next Week')).toHaveCount(0)
    await expect(group(page, 'Overdue').getByRole('heading')).toHaveText(
      /^Overdue, 0 tasks, 1 in hidden calendars/,
    )
    await undo(page).click()
    await expect(row(page, 'Poster')).toHaveCount(1)
    await expect(row(page, 'Essay')).toHaveCount(0)
    await expect.poll(() => tables.occurrence_states.length).toBe(3)
    await expectRest(page)
  })

  test('the next one of a series comes when the row leaves, and goes with Undo', async ({
    page,
  }) => {
    await open(page, { holds: true })
    const plants = row(page, 'Water the plants')
    await expect(plants).toContainText('Fri')
    await circle(page, 'Water the plants').click()
    await expect(circle(page, 'Water the plants')).toBeChecked()
    await expect(plants).toHaveCount(1)
    await expect(plants).toContainText('Fri')
    await letLeave(page)
    await expect(plants).toContainText('Sat')
    await expect(plants).toHaveCount(1)
    await expect(circle(page, 'Water the plants')).not.toBeChecked()
    await undo(page).click()
    await expect(plants).toContainText('Fri')
    await expect(plants).toHaveCount(1)
  })

  test('a failed save brings the row back and says so', async ({ page }) => {
    await open(page, { holds: true })
    const { promise: waits, resolve: fail } = Promise.withResolvers<undefined>()
    await page.route('**/rpc/set_occurrence_completed', async (route) => {
      await waits
      await route.abort()
    })
    await circle(page, 'Essay').click()
    await expect(circle(page, 'Essay')).toBeChecked()
    await letLeave(page)
    await expect(row(page, 'Essay')).toHaveCount(0)
    fail(undefined)
    await expect(page.getByText('The change could not be saved.')).toBeVisible()
    await expect(circle(page, 'Essay')).not.toBeChecked()
    await expect(undo(page)).toHaveCount(0)
  })

  test('leaving the page meanwhile loses nothing', async ({ page }) => {
    const tables = await open(page, { path: '/' })
    await badge(page).click()
    await circle(page, 'Essay').click()
    await page.getByRole('link', { name: 'Calendar', exact: true }).click()
    await expect(page.getByRole('checkbox', { name: 'Completed: Essay' })).toBeChecked()
    await expect.poll(() => tables.occurrence_states.length).toBe(2)
    await undo(page).click()
    await expect(page.getByRole('checkbox', { name: 'Completed: Essay' })).not.toBeChecked()
  })

  test('another device deletes the task while its row stays', async ({ page }) => {
    const tables = await open(page, { holds: true })
    await expect(row(page, 'Essay')).toHaveCount(1)
    tables.items = tables.items.filter(({ title }) => title !== 'Someday')
    // The answer loads everything again.
    await circle(page, 'Essay').click()
    await expect(row(page, 'Someday')).toHaveCount(0)
    await expect(circle(page, 'Essay')).toBeChecked()
    await letLeave(page)
    await expect(row(page, 'Essay')).toHaveCount(0)
  })

  test('Completed shows the last one first and opens tasks again', async ({ page }) => {
    const tables = createTables()
    const plants = tables.items.find(({ title }) => title === 'Water the plants')
    const add = (key: string, completed_at: string) => {
      tables.occurrence_states.push({
        item_id: plants?.id ?? '',
        occurrence_key: key,
        completed_at,
        is_cancelled: false,
      })
    }
    add('2026-12-25', '2026-12-23T04:00:00+00:00')
    // Not a date of the series
    add('2026-12-01', '2026-12-23T04:30:00+00:00')
    const { completed_at } = tables.occurrence_states[0] ?? {}
    await open(page, { tables })
    await show(page, 'Completed').click()
    await expect(show(page, 'Completed')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => titles(page)).toEqual(['Water the plants', 'Reading'])
    await expect(circle(page, 'Reading')).toBeChecked()

    await circle(page, 'Reading').click()
    await expect(circle(page, 'Reading')).not.toBeChecked()
    await expect(row(page, 'Reading')).toHaveCount(0)
    await expect(page.getByText('Moved to To Do')).toBeVisible()
    await show(page, 'To Do').click()
    await expect(group(page, 'Overdue')).toContainText('Reading')
    await undo(page).click()
    await expect(row(page, 'Reading')).toHaveCount(0)
    await show(page, 'Completed').click()
    await expect(row(page, 'Reading')).toHaveCount(1)
    // It has the time from before, so it has its place from before.
    expect(completed_at).toEqual(expect.any(String))
    await expect
      .poll(() => tables.occurrence_states.filter((state) => state.completed_at === completed_at))
      .toHaveLength(1)
    await expect.poll(() => titles(page)).toEqual(['Water the plants', 'Reading'])
  })

  test('when Undo in Completed fails, Retry sends the time from before', async ({ page }) => {
    const tables = await open(page)
    const before = structuredClone(tables.occurrence_states)
    await show(page, 'Completed').click()
    await circle(page, 'Reading').click()
    await expect.poll(() => tables.occurrence_states).toEqual([])
    const url = '**/rpc/set_occurrence_completed'
    await page.route(url, (route) => route.abort())
    await undo(page).click()
    await expect(page.getByText('The change could not be saved.')).toBeVisible()
    const retry = page.getByRole('button', { name: 'Retry', exact: true })
    // It can fail again.
    await retry.click()
    await expect(retry).toBeVisible()
    await page.unroute(url)
    await retry.click()
    await expect.poll(() => tables.occurrence_states).toEqual(before)
    await expect(circle(page, 'Reading')).toBeChecked()
  })

  test('the rest closes up, with one movement for each group', async ({ page }) => {
    await open(page, { holds: true })
    await circle(page, 'Lab report').click()
    await expect(circle(page, 'Lab report')).toBeChecked()
    await letLeave(page)
    await expect
      .poll(() =>
        page.evaluate(() =>
          document
            .getAnimations()
            .map(({ effect }) => (effect as KeyframeEffect).target)
            .filter((target) => target?.matches('section, li') && !target.matches('[data-ghost]'))
            .map((target) => target?.getAttribute('aria-label') ?? target?.textContent),
        ),
      )
      // The row below in the same group, and the groups below
      .toEqual([
        expect.stringContaining('Copy the scores'),
        'Today',
        'This Week',
        'Next Week',
        'No Date',
      ])
    await expectRest(page)
  })

  test('with the keyboard, the focus goes on to the next row', async ({ page }) => {
    await open(page)
    await circle(page, 'Quick quiz').focus()
    await page.keyboard.press('Space')
    await expect(row(page, 'Quick quiz')).toHaveCount(0)
    await expect(circle(page, 'Essay')).toBeFocused()
  })

  test('with less motion, rows only fade', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page)
    await circle(page, 'Lab report').click()
    await expect(row(page, 'Lab report')).toHaveCount(0)
    await expect(row(page, 'Essay')).toHaveCSS('transform', 'none')
    await expect(group(page, 'Today')).toHaveCSS('transform', 'none')
    await expectRest(page)
  })
})

test.describe('the menu', () => {
  test('sorts and groups, and stays open', async ({ page }) => {
    await open(page)
    await menuButton(page).click()
    await unfold(page, 'Group By')
    for (const [name, expected] of [
      ['Calendar', [/^Homework, 5/, /^Project, 2/, /^Choir tasks, 0 tasks, 2 in/]],
      ['Course', [/^Biology, 2/, /^ภาษาไทย, 1/, /^No Course, 4 tasks, 2 in/]],
      ['None', []],
    ] as const) {
      await radio(page, name).click()
      await expect(radio(page, name)).toBeChecked()
      await expect(headings(page)).toHaveText([...expected])
    }
    // The other one folds.
    await unfold(page, 'Sort By')
    await expect(radio(page, 'None')).toHaveCount(0)
    const firstWith = async (sorting: string, first: string, last: string, reversed: string) => {
      await radio(page, sorting).click()
      await expect.poll(async () => (await titles(page))[0]).toBe(first)
      await radio(page, last).click()
      await expect.poll(async () => (await titles(page))[0]).toBe(reversed)
    }
    await firstWith('Priority', 'Water the plants', 'Lowest First', LONG_THAI)
    await firstWith('Course', 'Quick quiz', 'Z to A', LONG_THAI)
    await firstWith('Calendar', 'Lab report', 'Reversed', 'Copy the scores')
    await firstWith('Due Date', 'Lab report', 'Latest First', 'Poster')
    await radio(page, 'Date Created').click()
    await expect(menu(page).getByRole('menuitem', { name: /^Sort By/ })).toHaveAccessibleName(
      'Sort By: Date Created, Oldest First',
    )

    await page.reload()
    await expect(rows(page)).toHaveCount(9)
    await expect(headings(page)).toHaveCount(0)
    await menuButton(page).click()
    const reset = menu(page).getByRole('menuitem', { name: 'Reset' })
    await expect(reset).toBeEnabled()
    await reset.click()
    await expect(headings(page)).toHaveCount(5)
    await expect(reset).toBeDisabled()
    await page.reload()
    await expect(headings(page)).toHaveCount(5)
  })

  test('filters both lists, and says when it hides everything', async ({ page }) => {
    await open(page)
    await menuButton(page).click()
    await unfold(page, 'Filter')
    await check(page, 'Biology').click()
    await expect.poll(() => titles(page)).toEqual(['Quick quiz', 'Water the plants'])
    await check(page, 'High').click()
    await expect.poll(() => titles(page)).toEqual(['Water the plants'])
    await expect(menu(page).getByRole('menuitem', { name: 'Filter: 2 Selected' })).toBeVisible()
    await check(page, 'Homework').click()
    await expect(page.getByText('No Matching Tasks')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    await expect(menuButton(page)).toHaveAccessibleName('Sort and filter, filter on')

    await show(page, 'Completed').click()
    await expect(page.getByText('No Matching Tasks')).toBeVisible()
    await menuButton(page).click()
    await expect(menu(page).getByRole('menuitem')).toHaveText([/^Filter/, 'Clear Filter'])
    await expect(check(page, 'Homework')).toBeChecked()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Clear Filter' }).click()
    await expect(row(page, 'Reading')).toHaveCount(1)
    await expect(menuButton(page)).toHaveAccessibleName('Filter')
  })

  test('Clear Filter in the list hands the focus to the first row', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('nudgly-tasks', JSON.stringify({ filter: { priorities: [1] } }))
    })
    await open(page)
    const clear = page.getByRole('button', { name: 'Clear Filter' })
    await clear.focus()
    await page.keyboard.press('Enter')
    await expect(clear).toHaveCount(0)
    await expect(row(page, 'Lab report').getByRole('link')).toBeFocused()
    expect(await page.locator('main').evaluate((element) => element.scrollTop)).toBe(0)
  })

  test('a tap on a heading of the menu keeps the focus in it', async ({ page }) => {
    await open(page)
    await menuButton(page).click()
    await unfold(page, 'Filter')
    await check(page, 'High').click()
    await menu(page).getByText('Priority', { exact: true }).click()
    await expect(check(page, 'High')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    await expect(menuButton(page)).toBeFocused()
  })

  test('a filter for a course that is gone hides nothing', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('nudgly-tasks', JSON.stringify({ filter: { courses: ['gone'] } }))
    })
    await open(page)
    await expect(rows(page)).toHaveCount(9)
    await expect(menuButton(page)).toHaveAccessibleName('Sort and filter')
    await menuButton(page).click()
    await expect(menu(page).getByRole('menuitem', { name: 'Reset' })).toBeDisabled()
  })

  test('upcoming events have no circle and are in no count', async ({ page }) => {
    await open(page)
    await menuButton(page).click()
    await check(page, 'Show Upcoming Events').click()
    await expect(row(page, 'Mock exam')).toHaveCount(1)
    await expect(row(page, 'Mock exam').getByRole('checkbox')).toHaveCount(0)
    await expect(row(page, 'Garden club')).toHaveCount(1)
    await expect(row(page, 'Secret plan')).toHaveCount(0)
    await expect(group(page, 'Next Week').getByRole('heading')).toHaveText(/^Next Week, 1 task/)
    await page.keyboard.press('Escape')
    await row(page, 'Mock exam').getByRole('link').click()
    await expect(page.getByRole('heading', { name: 'Event Details' })).toBeVisible()
  })

  test('with the keyboard', async ({ page }) => {
    await open(page)
    await menuButton(page).focus()
    await page.keyboard.press('Enter')
    const item = (name: RegExp) => menu(page).getByRole('menuitem', { name })
    await expect(item(/^Sort By/)).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(item(/^Sort By/)).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('ArrowDown')
    await expect(radio(page, 'Due Date')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Space')
    await expect(radio(page, 'Calendar')).toBeChecked()
    await expect(radio(page, 'Calendar')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(item(/^Sort By/)).toBeFocused()
    await expect(item(/^Sort By/)).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('End')
    await expect(item(/^Reset/)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(item(/^Reset/)).toBeDisabled()
    await expect(item(/^Reset/)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    await expect(menuButton(page)).toBeFocused()
  })

  test('a tap beside it only closes it', async ({ page }) => {
    await open(page)
    await menuButton(page).click()
    const box = await circle(page, 'Someday').boundingBox()
    await page.mouse.click((box?.x ?? 0) + 22, (box?.y ?? 0) + 22)
    await expect(menu(page)).toHaveCount(0)
    await expect(circle(page, 'Someday')).not.toBeChecked()
  })

  for (const size of [
    { width: 320, height: 568 },
    { width: 667, height: 375 },
  ]) {
    test(`fits and scrolls at ${size.width} by ${size.height}`, async ({ page }) => {
      await page.setViewportSize(size)
      await open(page)
      await menuButton(page).click()
      await unfold(page, 'Filter')
      await expectRest(page)
      const box = await menu(page).boundingBox()
      expect(box?.x).toBeGreaterThanOrEqual(0)
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.width)
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(size.height)
      await page.keyboard.press('End')
      await expect(menu(page).getByRole('menuitem', { name: 'Reset' })).toBeInViewport({ ratio: 1 })
    })
  }

  test('signing out forgets the choices', async ({ page }) => {
    await open(page)
    await menuButton(page).click()
    await unfold(page, 'Filter')
    await check(page, 'Biology').click()
    const read = () => page.evaluate(() => localStorage.getItem('nudgly-tasks'))
    expect(await read()).toContain('biology')
    await page.goto('/settings')
    await page.getByRole('button', { name: 'Sign Out' }).click()
    await expect(page.getByLabel('Password')).toBeVisible()
    expect(await read()).toBeNull()
  })
})

test.describe('time passes', () => {
  async function openAt(page: Page, time: string) {
    await page.clock.install({ time: new Date(time) })
    const tables = createTables()
    await mockSupabase(page, tables)
    await page.goto('/tasks')
    await expect(rows(page).first()).toBeVisible()
  }

  test('a task gets overdue while the menu is open, without scrolling the list', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 400 })
    await openAt(page, '2026-12-23T05:00:00Z')
    await expect(group(page, 'Today')).toContainText('Quick quiz')
    await page.locator('main').evaluate((main) => {
      main.scrollTop = 60
    })
    await menuButton(page).click()
    await unfold(page, 'Group By')
    await page.clock.runFor(4 * 60_000)
    await expect(group(page, 'Overdue')).toContainText('Quick quiz')
    await expect(group(page, 'Today')).not.toContainText('Quick quiz')
    await expect(radio(page, 'Course')).toBeVisible()
    expect(await page.locator('main').evaluate((main) => main.scrollTop)).toBe(60)
  })

  test('at midnight, tomorrow becomes today', async ({ page }) => {
    await openAt(page, '2026-12-23T16:58:00Z')
    await expect(group(page, 'This Week')).toContainText('Thu 14:00')
    await page.clock.runFor(3 * 60_000)
    await expect(group(page, 'Today')).toContainText(LONG_THAI)
    await expect(group(page, 'Today')).not.toContainText('Thu')
    await expect(group(page, 'Overdue')).toContainText('Essay')
  })
})

test.describe('the way', () => {
  test('back to the same calendar page, also after a reload', async ({ page }) => {
    await open(page, { path: '/month/2026-12-29' })
    await expect(page.getByRole('main', { name: 'Tuesday, December 29' })).toBeVisible()
    await badge(page).click()
    await expect(page).toHaveURL('/tasks')
    await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible()
    await expectRest(page)
    const back = page.getByRole('link', { name: 'Calendar', exact: true })
    await back.click()
    await expect(page).toHaveURL('/month/2026-12-29')
    await expect(page.getByRole('main', { name: 'Tuesday, December 29' })).toBeVisible()
    await expectRest(page)
    await page.goForward()
    await page.reload()
    await back.click()
    await expect(page).toHaveURL('/month/2026-12-29')
  })

  test('to the calendar when Tasks was opened by its address', async ({ page }) => {
    await open(page)
    await page.getByRole('link', { name: 'Calendar', exact: true }).click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('heading', { name: 'December' })).toBeVisible()
  })

  test('details and a new task lie on Tasks', async ({ page }) => {
    const tables = await open(page, { path: '/' })
    await badge(page).click()
    await row(page, 'Essay').getByRole('link').click()
    await expect(page.getByRole('heading', { name: 'Task Details' })).toBeVisible()
    await page.getByRole('checkbox', { name: 'Completed: Essay' }).click()
    await page.getByRole('button', { name: 'Tasks', exact: true }).click()
    await expect(page).toHaveURL('/tasks')
    await expect(row(page, 'Essay')).toHaveCount(0)

    await page.getByRole('link', { name: 'Add task' }).click()
    await expect(page).toHaveURL('/new?kind=task')
    const form = page.getByRole('dialog', { name: 'New Task', exact: true })
    await expect(form.getByRole('combobox', { name: 'Calendar' })).toHaveValue(HOMEWORK)
    await page.reload()
    await form.getByLabel('Title').fill('Pack the bag')
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(form).toHaveCount(0)
    await expect(row(page, 'Pack the bag')).toHaveCount(1)
    expect(tables.items.find(({ title }) => title === 'Pack the bag')?.kind).toBe('task')
  })

  test('a tick in the calendar shows in Tasks', async ({ page }) => {
    await open(page, { path: '/' })
    await page.getByRole('checkbox', { name: 'Completed: Essay' }).click()
    await expect(badge(page)).toHaveAccessibleName('Tasks, 2 due, 2 in hidden calendars')
    await badge(page).click()
    await expect(row(page, 'Quick quiz')).toHaveCount(1)
    await expect(row(page, 'Essay')).toHaveCount(0)
    await show(page, 'Completed').click()
    await expect(row(page, 'Essay')).toHaveCount(1)
  })

  test('there is one shell when the window becomes that of a Mac, and the page stays', async ({
    page,
  }) => {
    await open(page, { path: '/month/2026-12-29' })
    await badge(page).click()
    await show(page, 'Completed').click()
    await page.setViewportSize({ width: 1200, height: 800 })
    await expect(page.locator('[data-layer]')).toHaveCount(1)
    await expect(show(page, 'Completed')).toHaveAttribute('aria-pressed', 'true')
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('[data-layer]')).toHaveCount(2)
    await page.getByRole('link', { name: 'Calendar', exact: true }).click()
    await expect(page).toHaveURL('/month/2026-12-29')
  })
})

test.describe('on its side', () => {
  test.use({ isMobile: true, viewport: { width: 390, height: 844 } })

  test('Tasks stays open when the phone is turned', async ({ page }) => {
    await open(page, { path: '/day/2026-12-29' })
    await badge(page).click()
    await expect(rows(page)).toHaveCount(9)
    await page.setViewportSize({ width: 844, height: 390 })
    await expect(show(page, 'Completed')).toBeInViewport({ ratio: 1 })
    await expect(row(page, 'Copy the scores')).toBeInViewport({ ratio: 1 })
    await expect(page).toHaveURL('/tasks')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('link', { name: 'Calendar', exact: true }).click()
    await expect(page).toHaveURL('/day/2026-12-29')
  })
})

test.describe('the badge', () => {
  const readText = (locator: Locator) =>
    locator.evaluate((link) => {
      const range = document.createRange()
      const text = [...link.querySelectorAll('[aria-hidden]')].find((e) =>
        e.textContent.startsWith('Tasks'),
      )?.firstChild
      range.selectNodeContents(text ?? link)
      return range.getBoundingClientRect().x
    })

  test('counts what is due, apart for hidden calendars, and follows', async ({ page }) => {
    await open(page, { path: '/' })
    await expect(badge(page)).toHaveAccessibleName('Tasks, 3 due, 2 in hidden calendars')
    await expect(page.locator('[data-badges] > *')).toHaveText(['3', '2'])
    await page.getByRole('checkbox', { name: 'Completed: Essay' }).click()
    await expect(page.locator('[data-badges] > *')).toHaveText(['2', '2'])
  })

  test('is not there when nothing is due, and never moves the text', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    const tables = createTables()
    const due = tables.items
    tables.items = []
    await open(page, { path: '/', tables })
    await expect(page.getByText('No Events')).toBeVisible()
    await expect(badge(page)).toHaveAccessibleName('Tasks')
    const x = await readText(badge(page))

    const [task] = due.filter(({ title }) => title === 'Lab report')
    if (!task) throw new Error('No task')
    const createMany = (category_id: string, start: number) =>
      Array.from({ length: 120 }, (_, index) => ({
        ...task,
        category_id,
        id: `60000000-0000-4000-8000-${String(start + index).padStart(12, '0')}`,
      }))
    tables.items = [...createMany(HOMEWORK, 0), ...createMany(HIDDEN, 500)]
    await page.reload()
    await expect(page.locator('[data-badges] > *')).toHaveText(['99+', '99+'])
    await expect(badge(page)).toHaveAccessibleName('Tasks, 120 due, 120 in hidden calendars')
    expect(Math.abs((await readText(badge(page))) - x)).toBeLessThan(0.5)
    // They do not lie on the text in the middle.
    const calendars = await page.getByRole('link', { name: 'Calendars', exact: true }).boundingBox()
    const badges = await page.locator('[data-badges]').boundingBox()
    expect(badges?.x).toBeGreaterThan((calendars?.x ?? 0) + (calendars?.width ?? 0) - 16)
  })

  test('is not there before the calendar was loaded', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'))
    await mockSupabase(page, createEmptyData())
    await page.route(`${SUPABASE_URL}/rest/v1/items*`, (route) => route.abort())
    await page.goto('/')
    await expect(badge(page)).toHaveAccessibleName('Tasks')
  })
})
