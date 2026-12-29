import { expect, test, type Locator, type Page } from '@playwright/test'
import { createItemRow, createSampleData, type Tables } from './sampleData.ts'
import { mockSupabase, startSignedIn, SUPABASE_URL } from './supabase.ts'

const PHONE = { width: 402, height: 874 }
const MAC = { width: 1440, height: 903 }

test.use({
  viewport: MAC,
  timezoneId: 'Asia/Bangkok',
  // Requests that pass through a service worker do not reach the mock in WebKit.
  serviceWorkers: 'block',
})

test.beforeEach(async ({ context, page }) => {
  await startSignedIn(context)
  await page.clock.setFixedTime(new Date('2026-12-23T05:20:00Z'))
})

const HOMEWORK = '10000000-0000-4000-8000-000000000001'
const HIDDEN = '10000000-0000-4000-8000-00000000000a'
const SAVE = 'POST /rest/v1/rpc/save_item'
const allDay = (date: string) => ({ all_day: true, start_date: date, end_date: date })

/** The sample data with a series, and with a hidden calendar that has tasks. */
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
  add(2, { title: 'Water the plants', ...allDay('2026-12-25'), rrule: 'FREQ=DAILY' })
  return tables
}

async function open(page: Page, path = '/tasks', change?: (tables: Tables) => void) {
  const tables = createTables()
  change?.(tables)
  const requests = await mockSupabase(page, tables)
  await page.goto(path)
  await expect(page.locator('[data-entry]').first()).toBeVisible()
  return { tables, countSaves: () => requests.filter((name) => name === SAVE).length }
}

const LIVE = ':not([data-ghost], [data-ghost] *)'
const row = (page: Page, title: string) =>
  page.locator(`main li[data-entry]${LIVE}`).filter({ hasText: title })
const link = (page: Page, title: string) => row(page, title).getByRole('link')
const circle = (target: Locator) => target.getByRole('checkbox', { name: /^Completed: / })
const popover = (page: Page) => page.locator('[data-item-view]:not([data-ghost] *)')
const title = (page: Page) => popover(page).getByLabel('Title', { exact: true })
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const tasksLink = (page: Page) => page.getByRole('link', { name: /^Tasks/ })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const menu = (page: Page) => page.locator(`[role=menu]${LIVE}`)
const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Sidebar' })

/** So many overdue tasks that both badges say 99+ */
function addMany(tables: Tables) {
  for (const [group, category_id] of [HOMEWORK, HIDDEN].entries()) {
    for (let index = 0; index < 120; index++) {
      const id = `6000000${group}-0000-4000-8000-${String(index).padStart(12, '0')}`
      const row = { ...createItemRow(id), category_id, title: `Page ${index}` }
      tables.items.push({ ...row, kind: 'task', ...allDay('2026-12-21') })
    }
  }
}

async function getBox(target: Locator) {
  const box = await target.boundingBox()
  if (!box) throw new Error('Not visible')
  return box
}

async function openTask(page: Page, name: string) {
  await link(page, name).click()
  await expect(title(page)).toHaveValue(name)
}

/** On the right of the row or on its end, with the arrow at the height of its middle */
async function expectBeside(page: Page, name: string) {
  await expect(async () => {
    const item = await getBox(row(page, name))
    const box = await getBox(popover(page))
    const arrow = await getBox(popover(page).locator('> [aria-hidden]'))
    expect(box.x).toBeGreaterThan(item.x + 180)
    expect(box.x + box.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) - 7)
    expect(Math.abs(arrow.y + arrow.height / 2 - item.y - item.height / 2)).toBeLessThan(3)
  }).toPass()
}

test.describe('the frame', () => {
  test('stays where it is between the calendar and Tasks', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    const measure = () =>
      page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '#sidebar, #sidebar *, [aria-label=Sidebar], [data-toolbar] > *, [data-add], [data-badges] *, h1',
          ),
        ].map((element) => {
          const { x, y, height, width } = element.getBoundingClientRect()
          // The title is another one.
          return element.matches('h1') ? [x, y, height] : [x, y, height, width]
        }),
      )
    const before = await measure()
    await tasksLink(page).click()
    await expect(heading(page)).toHaveText('Tasks')
    await expect(page.locator('[data-layout="mac"]')).toHaveCount(1)
    expect(await measure()).toEqual(before)
    await expect(tasksLink(page)).toHaveAttribute('aria-current', 'page')
    await expect(tasksLink(page)).toHaveAccessibleName('Tasks, 2 due, 1 in hidden calendars')
    const views = page.getByRole('group', { name: 'View' })
    await expect(views.locator('[aria-pressed=true]')).toHaveCount(0)

    // It is there already.
    await tasksLink(page).click()
    await page.goBack()
    await expect(page).toHaveURL('/month/2026-12-29')
    await expect(tasksLink(page)).not.toHaveAttribute('aria-current')
  })

  for (const width of [768, 834]) {
    test(`the toolbar has room for long badges at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 903 })
      await open(page, '/month/2026-12-29', addMany)
      const expectRoom = async () => {
        await expect(page.locator('[data-badges] > *')).toHaveText(['99+', '99+'])
        const toolbar = await page.locator('[data-toolbar]').evaluate((element) => {
          const { left, right } = element.getBoundingClientRect()
          const buttons = [...element.querySelectorAll('a, button')]
            .map((button) => button.getBoundingClientRect())
            .map((box) => ({ left: box.left, right: box.right }))
          const badges = element.querySelector('[data-badges]')?.getBoundingClientRect().right
          const tasks = element.querySelector('[href="/tasks"]')?.getBoundingClientRect().right
          return { left, right, buttons, badges: badges ?? NaN, tasks: tasks ?? NaN }
        })
        let end = toolbar.left
        for (const { left, right } of toolbar.buttons) {
          expect(left).toBeGreaterThanOrEqual(end - 0.5)
          end = right
        }
        expect(toolbar.buttons.length).toBeGreaterThanOrEqual(7)
        expect(end).toBeLessThanOrEqual(toolbar.right - 11.5)
        expect(toolbar.badges).toBeLessThan(toolbar.tasks)
      }
      await expectRoom()
      await button(page, 'Sidebar').click()
      await expect(sidebar(page)).toBeVisible()
      await expectRoom()
      await tasksLink(page).click()
      await expect(heading(page)).toHaveText('Tasks')
      await expect(sidebar(page)).toBeVisible()
      await expectRoom()
      await button(page, 'Sidebar').click()
      await expect(sidebar(page)).toHaveCount(0)
      await expectRoom()
    })
  }

  test('the views are in the middle of the toolbar when there is room', async ({ page }) => {
    await open(page, '/month/2026-12-29', addMany)
    await expect(page.locator('[data-badges] > *')).toHaveText(['99+', '99+'])
    const toolbar = await getBox(page.locator('[data-toolbar]'))
    const views = await getBox(page.getByRole('group', { name: 'View' }))
    const difference = views.x + views.width / 2 - toolbar.x - toolbar.width / 2
    expect(Math.abs(difference)).toBeLessThan(1)
  })

  test('the sidebar, the highlight and the turned month stay', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    await button(page, 'Highlight Homework').click()
    await button(page, 'Show next month').click()
    await tasksLink(page).click()
    await expect(row(page, 'Poster')).toHaveAttribute('data-faded')
    await expect(row(page, 'Essay')).not.toHaveAttribute('data-faded')
    await expect(sidebar(page)).toContainText('January 2027')
    await button(page, 'Sidebar').click()
    await expect(sidebar(page)).toHaveCount(0)
    await button(page, 'Month').click()
    await expect(heading(page)).toHaveText('December 2026')
    await expect(sidebar(page)).toHaveCount(0)
    await expect(page.locator('main [data-faded]').first()).toBeAttached()
    await button(page, 'Sidebar').click()
    await expect(button(page, 'Highlight Homework')).toHaveAttribute('aria-pressed', 'true')
  })

  test('a hidden calendar can stand out here, and Escape ends that', async ({ page }) => {
    await open(page)
    await expect(link(page, 'Sort the notes')).toHaveCSS('opacity', '0.45')
    await button(page, 'Highlight Choir tasks').click()
    await expect(link(page, 'Sort the notes')).toHaveCSS('opacity', '1')
    await expect(link(page, 'Essay')).toHaveCSS('opacity', '0.3')
    // First the item, then the highlight
    await openTask(page, 'Essay')
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await expect(link(page, 'Poster')).toHaveCSS('opacity', '0.3')
    await page.keyboard.press('Escape')
    await expect(link(page, 'Poster')).toHaveCSS('opacity', '1')
    // Its events are left out, so there is nothing to stand out.
    await button(page, 'Highlight Hidden').click()
    await expect(row(page, 'Poster')).not.toHaveAttribute('data-faded')
  })

  test('nothing fades for a calendar without a row in the list', async ({ page }) => {
    await open(page)
    const faded = page.locator(`main [data-faded]${LIVE}`)
    // Its events are not in the list.
    await button(page, 'Highlight Exams').click()
    await expect(button(page, 'Highlight Exams')).toHaveAttribute('aria-pressed', 'true')
    await expect(faded).toHaveCount(0)
    await expect(link(page, 'Essay')).toHaveCSS('opacity', '1')
    await button(page, 'Sort and filter').click()
    await menu(page).getByRole('menuitemcheckbox', { name: 'Show Upcoming Events' }).click()
    await page.keyboard.press('Escape')
    await expect(row(page, 'Essay')).toHaveAttribute('data-faded')
    await expect(row(page, 'Mock exam')).not.toHaveAttribute('data-faded')

    // The last row leaves, and comes back.
    await button(page, 'Highlight Project').click()
    await expect(row(page, 'Essay')).toHaveAttribute('data-faded')
    await circle(row(page, 'Poster')).click()
    await expect(row(page, 'Poster')).toHaveCount(0)
    await expect(faded).toHaveCount(0)
    await expect(button(page, 'Highlight Project')).toHaveAttribute('aria-pressed', 'true')
    await button(page, 'Undo').click()
    await expect(row(page, 'Poster')).toHaveCount(1)
    await expect(row(page, 'Essay')).toHaveAttribute('data-faded')
  })

  test('rows behind Show More count for the highlight', async ({ page }) => {
    await open(page, '/tasks', addMany)
    await button(page, 'Highlight Project').click()
    await expect(row(page, 'Poster')).toHaveCount(0)
    await expect(row(page, 'Lab report')).toHaveAttribute('data-faded')
    for (let part = 0; part < 2; part++) await button(page, 'Show More').click()
    await expect(row(page, 'Poster')).not.toHaveAttribute('data-faded')
  })

  test('the focus stays on the same button', async ({ page }) => {
    await open(page, '/week/2026-12-29')
    await tasksLink(page).focus()
    await page.keyboard.press('Enter')
    await expect(heading(page)).toHaveText('Tasks')
    await expect(tasksLink(page)).toBeFocused()
    await button(page, 'Day').focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/day/2026-12-29')
    await expect(button(page, 'Day')).toBeFocused()
  })
})

test.describe('the way to the calendar', () => {
  test('views keep the day that was shown last, also after a reload', async ({ page }) => {
    await open(page, '/week/2026-12-29')
    await tasksLink(page).click()
    await page.keyboard.press('d')
    await expect(page).toHaveURL('/day/2026-12-29')
    await page.keyboard.press('ArrowRight')
    await expect(page).toHaveURL('/day/2026-12-30')
    await tasksLink(page).click()
    await page.reload()
    await expect(row(page, 'Essay')).toBeVisible()
    await button(page, 'Month').click()
    await expect(page).toHaveURL('/month/2026-12-30')
    await tasksLink(page).click()
    await page.keyboard.press('h')
    await expect(page).toHaveURL('/month/2026-12-23')
  })

  test('without a day it is today, and a day opens in the last view', async ({ page }) => {
    await open(page)
    await sidebar(page).getByRole('button', { name: 'Tuesday, December 8, 2026' }).click()
    await expect(page).toHaveURL('/month/2026-12-08')
    await page.keyboard.press('y')
    await expect(page).toHaveURL('/year/2026')
    await tasksLink(page).click()
    await sidebar(page).getByRole('button', { name: 'Wednesday, December 9, 2026' }).click()
    await expect(page).toHaveURL('/day/2026-12-09')
  })

  test('a day in the small month saves the open item first', async ({ page }) => {
    const { tables } = await open(page)
    await openTask(page, 'Essay')
    await title(page).fill('Long essay')
    await sidebar(page).getByRole('button', { name: 'Tuesday, December 8, 2026' }).click()
    await expect(page).toHaveURL('/month/2026-12-08')
    await expect(popover(page)).toHaveCount(0)
    expect(tables.items.some((item) => item.title === 'Long essay')).toBe(true)
  })

  test('a key that comes before the other page is drawn counts there', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    const press = (keys: string[]) =>
      page.evaluate((keys) => {
        for (const key of keys) {
          window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
        }
      }, keys)
    await tasksLink(page).click()
    await expect(heading(page)).toHaveText('Tasks')
    await press(['m', 'n'])
    await expect(page).toHaveURL('/new?date=2026-12-29')
    await expect(title(page)).toHaveValue('New Event')
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL('/month/2026-12-29')
  })
})

test.describe('T and H', () => {
  const STORED_VIEW = 'nudgly-mac-view'
  const storeView = (page: Page, view: string) =>
    page.evaluate(([key, view]) => {
      localStorage.setItem(key, view)
    }, [STORED_VIEW, view] as const)
  /** All of them before anything can be drawn */
  const pressAtOnce = (
    page: Page,
    keys: string[],
    options: { code?: string; repeat?: true; metaKey?: true; ctrlKey?: true; altKey?: true } = {},
  ) =>
    page.evaluate(
      ([keys, options]) => {
        for (const key of keys) {
          window.dispatchEvent(new KeyboardEvent('keydown', { ...options, key, bubbles: true }))
        }
      },
      [keys, options] as const,
    )
  const getHistory = (page: Page) =>
    page.evaluate(() => {
      const { usr } = window.history.state as { usr: unknown }
      return { length: window.history.length, usr }
    })
  const expectTasks = async (page: Page) => {
    await expect(heading(page)).toHaveText('Tasks')
    await expect(page).toHaveURL('/tasks')
  }
  const expectCalendar = async (page: Page, path: string, name: string) => {
    await expect(page).toHaveURL(path)
    await expect(heading(page)).toHaveText(name)
  }

  for (const { key, path, name } of [
    { key: 'd', path: '/day/2027-03-10', name: 'March 10, 2027' },
    { key: 'w', path: '/week/2027-03-10', name: 'March 2027' },
    { key: 'm', path: '/month/2027-03-10', name: 'March 2027' },
    { key: 'y', path: '/year/2027', name: '2027' },
  ]) {
    test(`T opens Tasks and goes back to ${path}`, async ({ page }) => {
      await open(page, '/month/2026-12-29')
      await page.goto(key === 'm' ? '/week/2027-03-10' : '/month/2027-03-10')
      await expect(heading(page)).toHaveText('March 2027')
      await page.keyboard.press(key)
      await expectCalendar(page, path, name)
      for (let time = 0; time < 2; time++) {
        await page.keyboard.press('t')
        await expectTasks(page)
        await page.keyboard.press('t')
        await expectCalendar(page, path, name)
      }
    })
  }

  test('the key and the button do the same', async ({ page }) => {
    await open(page, '/week/2026-12-29')
    await page.keyboard.press('t')
    await expectTasks(page)
    const byKey = await getHistory(page)
    await page.keyboard.press('t')
    await expect(page).toHaveURL('/week/2026-12-29')
    await tasksLink(page).click()
    await expectTasks(page)
    expect(await getHistory(page)).toEqual(byKey)
    await page.keyboard.press('t')
    await expect(page).toHaveURL('/week/2026-12-29')
  })

  test('a scrolled month comes back, also when it still scrolls', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    const scroller = page.getByRole('main').locator('[data-scroller]')
    await scroller.evaluate((element) => {
      element.scrollTop += (element.clientHeight / 6) * 9
    })
    await expectCalendar(page, '/month/2027-02-01', 'February 2027')
    await page.keyboard.press('t')
    await expectTasks(page)
    await page.keyboard.press('t')
    await expectCalendar(page, '/month/2027-02-01', 'February 2027')

    // The key comes as soon as the month is another one. The address has not followed yet.
    const left = await scroller.evaluate(async (element) => {
      element.scrollTop += (element.clientHeight / 6) * 9
      while (document.querySelector('h1')?.textContent !== 'April 2027') {
        await new Promise((resolve) => setTimeout(resolve))
      }
      const { pathname } = window.location
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 't' }))
      return pathname
    })
    expect(left).toBe('/month/2027-02-01')
    await expectTasks(page)
    await page.keyboard.press('t')
    await expectCalendar(page, '/month/2027-04-01', 'April 2027')
  })

  test('quick keys all count', async ({ page }) => {
    await open(page, '/week/2026-12-29')
    const { length } = await getHistory(page)
    await pressAtOnce(page, ['t', 't'])
    await expect.poll(async () => (await getHistory(page)).length).toBe(length + 1)
    await expectCalendar(page, '/week/2026-12-29', 'December 2026 – January 2027')
    await pressAtOnce(page, ['t', 't', 't'])
    // Tasks also shows on the way.
    await page.waitForTimeout(500)
    await expectTasks(page)
    // Going back takes a moment, and nothing may go back twice.
    await pressAtOnce(page, ['t', 't', 't'])
    await expectCalendar(page, '/week/2026-12-29', 'December 2026 – January 2027')
    await pressAtOnce(page, ['t', 't', 'd'])
    await expectCalendar(page, '/day/2026-12-29', 'December 29, 2026')
    await pressAtOnce(page, ['t', 'h'])
    await expectCalendar(page, '/day/2026-12-23', 'December 23, 2026')
    await pressAtOnce(page, ['t', 'w'])
    await expectCalendar(page, '/week/2026-12-23', 'December 2026')
    await pressAtOnce(page, ['t', 'n'])
    await expect(title(page)).toHaveValue('New Task')
    await page.keyboard.press('Escape')
    await expectTasks(page)
    await pressAtOnce(page, ['t', 'ArrowRight'])
    await expect(page).toHaveURL('/week/2026-12-30')
  })

  test('a held key, other keys and typing do nothing', async ({ page }) => {
    await open(page, '/week/2026-12-29')
    await pressAtOnce(page, ['t', 'h'], { repeat: true })
    await pressAtOnce(page, ['t', 'h'], { metaKey: true })
    await pressAtOnce(page, ['t', 'h'], { ctrlKey: true })
    await pressAtOnce(page, ['t', 'h'], { altKey: true })
    await page.waitForTimeout(200)
    await expect(page).toHaveURL('/week/2026-12-29')
    // By the place of the key
    await pressAtOnce(page, ['ะ'], { code: 'KeyT' })
    await expectTasks(page)
    await button(page, 'Sort and filter').click()
    await expect(menu(page)).toBeVisible()
    await page.keyboard.press('t')
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    await expectTasks(page)
    await openTask(page, 'Essay')
    await title(page).fill('')
    await title(page).pressSequentially('th')
    await expect(title(page)).toHaveValue('th')
    await expect(page).toHaveURL(/\/items\//)
  })

  test('Back and Forward stay simple after many presses', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    await page.keyboard.press('w')
    await expect(page).toHaveURL('/week/2026-12-29')
    const { length } = await getHistory(page)
    for (let time = 0; time < 3; time++) {
      await page.keyboard.press('t')
      await expectTasks(page)
      await page.keyboard.press('t')
      await expect(page).toHaveURL('/week/2026-12-29')
      await expect(heading(page)).toHaveText('December 2026 – January 2027')
    }
    expect((await getHistory(page)).length).toBe(length + 1)
    await page.goForward()
    await expectTasks(page)
    await page.goBack()
    await expect(page).toHaveURL('/week/2026-12-29')
    await page.goBack()
    await expect(page).toHaveURL('/month/2026-12-29')
    await expect(heading(page)).toHaveText('December 2026')
  })

  test('what another window shows does not count, also after a reload', async ({ page }) => {
    await open(page, '/week/2026-12-29')
    await page.keyboard.press('t')
    await expectTasks(page)
    await storeView(page, 'year')
    await page.keyboard.press('t')
    await expect(page).toHaveURL('/week/2026-12-29')

    await page.keyboard.press('t')
    await expectTasks(page)
    await storeView(page, 'year')
    await page.reload()
    await expect(row(page, 'Essay')).toBeVisible()
    await page.keyboard.press('t')
    await expectCalendar(page, '/week/2026-12-29', 'December 2026 – January 2027')

    await page.keyboard.press('t')
    await expectTasks(page)
    await storeView(page, 'year')
    await page.reload()
    await expect(row(page, 'Essay')).toBeVisible()
    await page.keyboard.press('h')
    await expect(page).toHaveURL('/week/2026-12-23')
  })

  test('an address without a view keeps the one that was shown', async ({ page }) => {
    await open(page, '/')
    await expect(button(page, 'Month')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('t')
    await expectTasks(page)
    await storeView(page, 'year')
    await page.keyboard.press('t')
    await expectCalendar(page, '/', 'December 2026')
    await expect(button(page, 'Month')).toHaveAttribute('aria-pressed', 'true')
  })

  test('Tasks opened by its address leads to the last view and today', async ({ page }) => {
    await open(page)
    await storeView(page, 'week')
    await page.reload()
    await expect(row(page, 'Essay')).toBeVisible()
    await page.keyboard.press('t')
    await expect(page).toHaveURL('/week/2026-12-23')
    const { length } = await getHistory(page)
    for (let time = 0; time < 2; time++) {
      await page.keyboard.press('t')
      await expectTasks(page)
      await page.keyboard.press('t')
      await expect(page).toHaveURL('/week/2026-12-23')
    }
    expect((await getHistory(page)).length).toBe(length + 1)
    await page.goBack()
    await expectTasks(page)
  })

  test('H goes to today, from the calendar and from Tasks', async ({ page }) => {
    await open(page, '/week/2026-12-29')
    await page.keyboard.press('h')
    await expect(page).toHaveURL('/week/2026-12-23')
    await page.keyboard.press('ArrowRight')
    await expect(page).toHaveURL('/week/2026-12-30')
    await page.keyboard.press('t')
    await expectTasks(page)
    await page.keyboard.press('h')
    await expect(page).toHaveURL('/week/2026-12-23')
    await expect(heading(page)).toHaveText('December 2026')
  })
})

test.describe('an open item', () => {
  test('lies beside its row, also in narrow windows', async ({ page }) => {
    await open(page)
    await openTask(page, 'Essay')
    await expectBeside(page, 'Essay')
    await expect(page).toHaveURL(/\/items\//)
    await page.setViewportSize({ width: 900, height: 700 })
    await expectBeside(page, 'Essay')
    await popover(page).getByRole('button', { name: /^Date and time/ }).click()
    await expectBeside(page, 'Essay')
    await page.setViewportSize({ width: 768, height: 700 })
    await expectBeside(page, 'Essay')
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await expect(link(page, 'Essay')).toBeFocused()
  })

  test('one click on another row saves the first and opens the other', async ({ page }) => {
    const { countSaves } = await open(page)
    await openTask(page, 'Essay')
    await title(page).fill('Long essay')
    await link(page, 'Poster').click()
    await expect(title(page)).toHaveValue('Poster')
    await expectBeside(page, 'Poster')
    await expect(row(page, 'Long essay')).toHaveCount(1)
    expect(countSaves()).toBe(1)
    // Its own row changes nothing.
    await link(page, 'Poster').click()
    await expect(title(page)).toHaveValue('Poster')
    await page.goBack()
    await expect(page).toHaveURL('/tasks')
    await expect(popover(page)).toHaveCount(0)
    await page.goForward()
    await expect(title(page)).toHaveValue('Poster')
  })

  test('stays when it cannot be saved, whatever is clicked', async ({ page }) => {
    const { countSaves } = await open(page)
    await openTask(page, 'Essay')
    await title(page).fill('')
    await link(page, 'Poster').click()
    await expect(popover(page).getByRole('alert')).toContainText('Type a title.')
    await button(page, 'Month').click()
    await tasksLink(page).click()
    await expect(title(page)).toHaveValue('')
    await expect(page).toHaveURL(/\/items\//)
    expect(countSaves()).toBe(0)
    await title(page).fill('Essay 2')
    await link(page, 'Poster').click()
    await expect(title(page)).toHaveValue('Poster')
  })

  test('a double click opens it once', async ({ page }) => {
    await open(page)
    await link(page, 'Essay').dblclick()
    await expect(title(page)).toHaveValue('Essay')
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await expect(page).toHaveURL('/tasks')
  })

  test('its circle takes the row away, and it stays in use', async ({ page }) => {
    const { tables } = await open(page)
    await openTask(page, 'Lab report')
    await expectBeside(page, 'Lab report')
    const before = await getBox(popover(page))
    await circle(popover(page)).click()
    await expect(row(page, 'Lab report')).toHaveCount(0)
    await expect(circle(popover(page))).toBeChecked()
    await expect(tasksLink(page)).toHaveAccessibleName('Tasks, 1 due, 1 in hidden calendars')
    await expect(page.locator('[data-ghost]')).toHaveCount(0)
    const after = await getBox(popover(page))
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(2)
    // It points at nothing.
    await expect(popover(page).locator('> [aria-hidden]')).toHaveCount(0)

    await title(page).fill('Lab report 2')
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(tables.items.some((item) => item.title === 'Lab report 2')).toBe(true)
    // The next row has the focus.
    await expect(link(page, 'Essay')).toBeFocused()
    await button(page, 'Completed').click()
    await expect(row(page, 'Lab report 2')).toHaveCount(1)
  })

  test('the circle in its row works while it is open', async ({ page }) => {
    await open(page)
    await openTask(page, 'Lab report')
    await circle(row(page, 'Lab report')).click()
    await expect(circle(popover(page))).toBeChecked()
    await expect(row(page, 'Lab report')).toHaveCount(0)
    await expect(title(page)).toHaveValue('Lab report')
    await button(page, 'Undo').click()
    await expect(row(page, 'Lab report')).toHaveCount(1)
    await expect(popover(page)).toHaveCount(0)
  })

  test('follows its row when another one leaves', async ({ page }) => {
    await open(page)
    await openTask(page, 'Poster')
    await expectBeside(page, 'Poster')
    const { y } = await getBox(row(page, 'Poster'))
    // As with the keyboard, which does not close the open item
    await circle(row(page, 'Essay')).evaluate((element: HTMLElement) => {
      element.click()
    })
    await expect(row(page, 'Essay')).toHaveCount(0)
    await expect(page.locator('[data-ghost]')).toHaveCount(0)
    expect((await getBox(row(page, 'Poster'))).y).toBeLessThan(y - 20)
    await expectBeside(page, 'Poster')
  })

  test('another date moves the row, and the focus follows', async ({ page }) => {
    await open(page)
    await openTask(page, 'Essay')
    await popover(page).getByRole('button', { name: /^Date and time/ }).click()
    await popover(page).getByRole('checkbox', { name: 'Date', exact: true }).click()
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    const group = page.locator(`section[aria-label="No Date"]${LIVE}`)
    await expect(group.locator('li').filter({ hasText: 'Essay' })).toHaveCount(1)
    await expect(link(page, 'Essay')).toBeFocused()
  })

  test('one of a series can be ticked, changed and deleted', async ({ page }) => {
    const { tables } = await open(page)
    const read = () => ({
      rrule: tables.items.find((item) => item.title === 'Water the plants')?.rrule,
      states: tables.occurrence_states,
    })
    await openTask(page, 'Water the plants')
    await expectBeside(page, 'Water the plants')
    await circle(popover(page)).click()
    // The next one has taken its place.
    await expect(row(page, 'Water the plants')).toContainText('Sat')
    await expect(circle(popover(page))).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)

    await openTask(page, 'Water the plants')
    await title(page).fill('Water the roses')
    await link(page, 'Essay').click()
    const scopes = page.getByRole('dialog', { name: 'This is a repeating task.', exact: true })
    await scopes.getByRole('button', { name: 'Cancel' }).click()
    await expect(title(page)).toHaveValue('Water the roses')
    await expect(title(page)).toBeFocused()
    await link(page, 'Essay').click()
    await scopes.getByRole('button', { name: 'Save for This Task Only' }).click()
    await expect(title(page)).toHaveValue('Essay')
    await expect(row(page, 'Water the roses')).toContainText('Sat')
    await expect(row(page, 'Water the plants')).toContainText('Sun')
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)

    const before = structuredClone(read())
    await openTask(page, 'Water the plants')
    await popover(page).getByRole('button', { name: 'Delete Task' }).click()
    await page
      .getByRole('dialog', { name: /This is a repeating task\.$/ })
      .getByRole('button', { name: 'Delete All Future Tasks' })
      .click()
    await expect(popover(page)).toHaveCount(0)
    await expect(row(page, 'Water the plants')).toHaveCount(0)
    await button(page, 'Undo').click()
    await expect(row(page, 'Water the plants')).toContainText('Sun')
    expect(read()).toEqual(before)
  })

  test('is there again after a reload', async ({ page }) => {
    await open(page, '/month/2026-12-29')
    await tasksLink(page).click()
    await openTask(page, 'Essay')
    await page.reload()
    await expect(title(page)).toHaveValue('Essay')
    await expect(heading(page)).toHaveText('Tasks')
    await expectBeside(page, 'Essay')
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL('/tasks')
    await page.goBack()
    await expect(page).toHaveURL('/month/2026-12-29')
  })

  test('typed text stays when the window gets narrow and wide', async ({ page }) => {
    const { countSaves } = await open(page, '/month/2026-12-29')
    await tasksLink(page).click()
    await button(page, 'Completed').click()
    await button(page, 'To Do').click()
    await openTask(page, 'Essay')
    await title(page).fill('Long essay')
    await page.setViewportSize(PHONE)
    await expect(page.locator('[data-layout="mac"]')).toHaveCount(0)
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Long essay')
    await page.setViewportSize(MAC)
    await expect(title(page)).toHaveValue('Long essay')
    await expect(heading(page)).toHaveText('Tasks')
    expect(countSaves()).toBe(0)
    await button(page, 'Month').click()
    await expect(page).toHaveURL('/month/2026-12-29')
    expect(countSaves()).toBe(1)
  })

  test('Backspace deletes nothing', async ({ page }) => {
    const { tables } = await open(page)
    const count = tables.items.length
    await link(page, 'Essay').focus()
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Delete')
    await page.keyboard.press('ArrowRight')
    await expect(page).toHaveURL('/tasks')
    await expect(row(page, 'Essay')).toHaveCount(1)
    expect(tables.items.filter(({ deleted_at }) => deleted_at === null)).toHaveLength(count)
  })
})

test.describe('a new task', () => {
  test('N and Add open it at the button, and it gets the focus in the list', async ({ page }) => {
    const { tables } = await open(page)
    await page.keyboard.press('n')
    await expect(page).toHaveURL('/new?kind=task')
    await expect(title(page)).toBeFocused()
    await expect(title(page)).toHaveValue('New Task')
    await expect(async () => {
      const add = await getBox(page.locator('[data-add]'))
      const box = await getBox(popover(page))
      const arrow = await getBox(popover(page).locator('> [aria-hidden]'))
      expect(box.y).toBeGreaterThan(add.y + add.height)
      expect(Math.abs(arrow.x + arrow.width / 2 - add.x - add.width / 2)).toBeLessThan(3)
    }).toPass()
    await title(page).fill('Pack the bag')
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    await expect(link(page, 'Pack the bag')).toBeFocused()
    expect(tables.items.find((item) => item.title === 'Pack the bag')?.kind).toBe('task')

    // One that nobody touched goes away.
    await page.getByRole('link', { name: 'Add', exact: true }).click()
    await expect(title(page)).toHaveValue('New Task')
    await heading(page).click({ position: { x: 400, y: 10 }, force: true })
    await expect(popover(page)).toHaveCount(0)
    await expect(row(page, 'New Task')).toHaveCount(0)
  })

  test('in the calendar, N still adds an event', async ({ page }) => {
    await open(page)
    await button(page, 'Month').click()
    await expect(heading(page)).toHaveText('December 2026')
    await page.keyboard.press('n')
    await expect(title(page)).toHaveValue('New Event')
  })
})

test.describe('the menu', () => {
  test('keeps its keys, and Escape closes only the menu', async ({ page }) => {
    await open(page)
    await button(page, 'Highlight Homework').click()
    await button(page, 'Sort and filter').focus()
    await page.keyboard.press('Enter')
    await expect(menu(page)).toBeVisible()
    for (const key of ['n', 'm', '/']) await page.keyboard.press(key)
    await expect(page).toHaveURL('/tasks')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await menu(page).getByRole('menuitemradio', { name: 'Calendar', exact: true }).click()
    await expect(page.locator(`main h2${LIVE}`)).toHaveText([/^Homework/, /^Project/, /^Choir tasks/])
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    await expect(button(page, 'Sort and filter')).toBeFocused()
    await expect(row(page, 'Poster')).toHaveAttribute('data-faded')
  })

  test('the mouse never takes the focus out of it', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 420 })
    await open(page)
    const opener = button(page, 'Sort and filter')
    await opener.click()
    const item = (name: RegExp) => menu(page).getByRole('menuitem', { name })
    await expect(item(/^Sort By/)).toBeFocused()
    await opener.click()
    await expect(menu(page)).toHaveCount(0)
    await expect(opener).toBeFocused()

    await opener.click()
    await item(/^Filter/).click()
    await expect(item(/^Filter/)).toBeFocused()
    const choice = (name: string) => menu(page).getByRole('menuitemcheckbox', { name, exact: true })
    await choice('High').click()
    await expect(choice('High')).toBeChecked()
    await expect(choice('High')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(choice('Medium')).toBeFocused()
    await choice('High').click()
    await expect(choice('High')).not.toBeChecked()

    // A heading is no choice.
    await menu(page).getByText('Priority', { exact: true }).click()
    await expect(choice('High')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(choice('Medium')).toBeFocused()

    // The mouse goes down on the button and up somewhere else.
    const { x, y } = await getBox(opener)
    await page.mouse.move(x + 14, y + 14)
    await page.mouse.down()
    await page.mouse.move(x - 100, y + 60)
    await page.mouse.up()
    await expect(choice('Medium')).toBeFocused()

    // It still scrolls. What has unfolded comes into sight by itself, which can go on until now.
    const getTop = () => menu(page).evaluate((element) => element.scrollTop)
    for (const distance of [-1000, 1000]) {
      await expect(async () => {
        await page.mouse.wheel(0, distance)
        if (distance < 0) expect(await getTop()).toBe(0)
        else expect(await getTop()).toBeGreaterThan(100)
      }).toPass()
    }

    await menu(page).getByText('Priority', { exact: true }).click()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    await expect(opener).toBeFocused()
  })

  test('a choice that goes away hands the focus to its section', async ({ page }) => {
    // Events are not shown any more, so their calendar is offered only while it is chosen.
    const events = createTables().categories.find(({ kind }) => kind === 'event')
    if (!events) throw new Error('No calendar for events')
    await page.addInitScript((id) => {
      localStorage.setItem('nudgly-tasks', JSON.stringify({ filter: { categories: [id] } }))
    }, events.id)
    await mockSupabase(page, createTables())
    await page.goto('/tasks')
    await button(page, 'Sort and filter, filter on').click()
    await menu(page).getByRole('menuitem', { name: /^Filter/ }).click()
    const choice = menu(page).getByRole('menuitemcheckbox', { name: events.name, exact: true })
    await choice.click()
    await expect(choice).toHaveCount(0)
    await expect(menu(page).getByRole('menuitem', { name: /^Filter/ })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
  })

  test('Clear Filter in the list hands the focus to the first row', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('nudgly-tasks', JSON.stringify({ filter: { priorities: [1] } }))
    })
    await mockSupabase(page, createTables())
    const clear = button(page, 'Clear Filter')
    for (const input of ['keyboard', 'mouse']) {
      await page.goto('/tasks')
      if (input === 'mouse') {
        await clear.click()
      } else {
        await clear.focus()
        await page.keyboard.press('Enter')
      }
      await expect(clear).toHaveCount(0)
      await expect(link(page, 'Lab report')).toBeFocused()
    }
    // From the menu, the focus stays there.
    await page.reload()
    await button(page, 'Sort and filter, filter on').click()
    await menu(page).getByRole('menuitem', { name: /^Filter/ }).click()
    await menu(page).getByRole('menuitem', { name: 'Clear Filter' }).click()
    await expect(row(page, 'Lab report')).toHaveCount(1)
    await expect(menu(page).getByRole('menuitem', { name: 'Clear Filter' })).toBeFocused()
  })

  test('a click anywhere else only closes it, and it fits a low window', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 420 })
    await open(page)
    await button(page, 'Sort and filter').click()
    await menu(page).getByRole('menuitem', { name: /^Filter/ }).click()
    await expect(async () => {
      const { y, height } = await getBox(menu(page))
      expect(y + height).toBeLessThanOrEqual(420)
    }).toPass()
    const { x, y } = await getBox(button(page, 'Highlight Homework'))
    await page.mouse.click(x + 60, y + 10)
    await expect(menu(page)).toHaveCount(0)
    await expect(button(page, 'Highlight Homework')).toHaveAttribute('aria-pressed', 'false')
  })
})

test('a tick, the badge and the calendar agree', async ({ page }) => {
  await open(page)
  await circle(row(page, 'Essay')).click()
  await expect(tasksLink(page)).toHaveAccessibleName('Tasks, 1 due, 1 in hidden calendars')
  await expect(row(page, 'Essay')).toHaveCount(0)
  await button(page, 'Month').click()
  const essay = page.getByRole('checkbox', { name: 'Completed: Essay' })
  await expect(essay).toBeChecked()
  await essay.click()
  await expect(tasksLink(page)).toHaveAccessibleName('Tasks, 2 due, 1 in hidden calendars')
  await tasksLink(page).click()
  await expect(circle(row(page, 'Essay'))).not.toBeChecked()
})

test('an open item of the search shows on Tasks', async ({ page }) => {
  await open(page)
  await page.keyboard.press('/')
  await expect(page).toHaveURL('/search')
  await page.getByRole('searchbox').fill('poster')
  await page.locator('[data-layer=search]').getByRole('link', { name: /Poster/ }).click()
  await expect(title(page)).toHaveValue('Poster')
  await expect(heading(page)).toHaveText('Tasks')
  await expectBeside(page, 'Poster')
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL('/tasks')
})

test('says when the files for an open item did not load', async ({ page }) => {
  await page.route(/EventGrid-.*\.js/, (route) => route.abort())
  await mockSupabase(page, createTables())
  await page.goto('/tasks')
  await expect(page.getByText('The calendar could not be loaded.')).toBeVisible()
  await expect(row(page, 'Essay')).toBeVisible()
  await expect(button(page, 'Retry')).toBeVisible()
})

test('counts of a failed save go back', async ({ page }) => {
  await open(page)
  await page.route(`${SUPABASE_URL}/rest/v1/rpc/set_occurrence_completed`, (route) => route.abort())
  await circle(row(page, 'Essay')).click()
  await expect(page.getByText('The change could not be saved.')).toBeVisible()
  await expect(tasksLink(page)).toHaveAccessibleName('Tasks, 2 due, 1 in hidden calendars')
  await expect(circle(row(page, 'Essay'))).not.toBeChecked()
})
