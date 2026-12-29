import { expect, test, type Locator, type Page } from '@playwright/test'
import { createSampleData, type ItemRow, type Tables } from './sampleData.ts'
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

const ITEM = '20000000-0000-4000-8000-0000000000'
/** An event on Wednesdays and Saturdays from December 2, for whole days */
const GARDEN = `${ITEM}01`
/** A task on every day from December 28 to 31. The one of December 29 is completed. */
const READING = `${ITEM}08`
/** An event on every day from December 28 to 31, from 9:00 to 10:30 */
const EXAM = `${ITEM}09`
/** Another event, which does not repeat */
const BOTANY = `${ITEM}02`
const COMPLETED_AT = '2026-12-22T05:00:00+00:00'
const WEEK = '/week/2026-12-29'
const HOUR_PX = 60
const EDIT_URL = `${SUPABASE_URL}/rest/v1/rpc/edit_occurrence`
const DELETE_URL = `${SUPABASE_URL}/rest/v1/rpc/delete_occurrence`
const THIS = 'Save for This Event Only'
const FUTURE = 'Save for All Future Events'

async function open(page: Page, path = WEEK, until = '20261231') {
  const tables = createSampleData()
  Object.assign(getItem(tables, READING), {
    start_date: '2026-12-28',
    end_date: '2026-12-28',
    rrule: 'FREQ=DAILY;UNTIL=20261231',
  })
  Object.assign(getItem(tables, EXAM), {
    start_at: '2026-12-28T09:00:00+07:00',
    end_at: '2026-12-28T10:30:00+07:00',
    rrule: `FREQ=DAILY;UNTIL=${until}`,
  })
  tables.occurrence_states = [
    {
      item_id: READING,
      occurrence_key: '2026-12-29',
      completed_at: COMPLETED_AT,
      is_cancelled: false,
    },
  ]
  const requests = await mockSupabase(page, tables)
  await page.goto(path)
  await expect(page.locator('[data-entry]').first()).toBeVisible()
  const count = (name: string) => requests.filter((request) => request.endsWith(`/${name}`)).length
  return { tables, requests, countEdits: () => count('edit_occurrence') }
}

function getItem(tables: Tables, id: string): ItemRow {
  const item = tables.items.find((other) => other.id === id)
  if (!item) throw new Error('No such item')
  return item
}
const ELSEWHERE_AT = '2026-12-23T05:10:00+00:00'
const changeElsewhere = (item: ItemRow, change: Partial<ItemRow>) =>
  Object.assign(
    item,
    { rev: item.rev + 1, updated_at: ELSEWHERE_AT, rev_changed_at: ELSEWHERE_AT },
    change,
  )
const findTitle = (tables: Tables, title: string) =>
  tables.items.filter((item) => item.title === title && item.deleted_at === null)
const instant = (text: string) => new Date(text).toISOString()

const LIVE = ':not([data-ghost], [data-ghost] *)'
const entry = (page: Page, id: string, key: string) =>
  page.getByRole('main').locator(`[data-entry="${id} ${key}"]`)
const popover = (page: Page) => page.locator('[data-item-view]:not([data-ghost] *)')
const field = (page: Page, name: string) => popover(page).getByLabel(name, { exact: true })
const expand = (page: Page) => popover(page).getByRole('button', { name: /^Date and time/ }).click()
const scopes = (page: Page, kind = 'event') =>
  page.getByRole('dialog', { name: `This is a repeating ${kind}.`, exact: true })
const deletion = (page: Page, kind = 'event') =>
  page.getByRole('dialog', {
    name: `Are you sure you want to delete this ${kind}? This is a repeating ${kind}.`,
    exact: true,
  })
const press = (dialog: Locator, name: string) =>
  dialog.getByRole('button', { name, exact: true }).click()
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true })

async function openEntry(page: Page, id: string, key: string) {
  await entry(page, id, key).click()
  await expect(popover(page)).toBeVisible()
}

/** Where the entries with this text are, as "2026-12-29 09:00" */
const listPlaces = (page: Page, text: string) =>
  page.getByRole('main').evaluate(
    (main, { text, live }) => {
      const headers = [...main.querySelectorAll('[data-date]')].map((element) => ({
        date: element.getAttribute('data-date') ?? '',
        box: element.getBoundingClientRect(),
      }))
      return [...main.querySelectorAll(`[data-entry]${live}`)]
        .filter((element) => element.textContent.includes(text))
        .map((element) => {
          const { left, width } = element.getBoundingClientRect()
          const x = left + Math.min(width / 2, 60)
          const date = headers.find(({ box }) => box.left <= x && x < box.right)?.date
          return `${date?.slice(5)} ${/\d\d:\d\d/.exec(element.textContent)?.[0] ?? 'all day'}`
        })
        .sort()
    },
    { text, live: LIVE },
  )

async function getCenter(target: Locator) {
  const box = await target.boundingBox()
  if (!box) throw new Error('Not visible')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
const getDayWidth = async (page: Page) => {
  const box = await page.getByRole('main').locator('[data-date="2026-12-30"]').first().boundingBox()
  return box?.width ?? NaN
}
interface Point {
  x: number
  y: number
}
async function drag(page: Page, from: Point, { x = 0, y = 0 }: Partial<Point>) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + x / 2, from.y + y / 2, { steps: 4 })
  await page.mouse.move(from.x + x, from.y + y, { steps: 4 })
  await page.mouse.up()
}

/**
 * As soon as the occurrence is dropped at a place with this text, the button goes down again and moves it
 * further. Real presses take a different time on every machine.
 */
const dragAgainAtOnce = (page: Page, entryId: string, text: string, by: number) =>
  page.evaluate(
    ({ entryId, text, by }) => {
      const wait = () => new Promise((resolve) => setTimeout(resolve, 5))
      let place = { clientX: 0, clientY: 0 }
      const send = (type: string, y: number, buttons: number) => {
        const { clientX, clientY } = place
        const init = { bubbles: true, cancelable: true, clientX, clientY: clientY + y, buttons }
        const target = document.elementFromPoint(clientX, clientY + y)
        target?.dispatchEvent(new MouseEvent(type, init))
      }
      const dragAgain = async () => {
        send('mousedown', 0, 1)
        for (let step = 1; step <= 4; step++) {
          await wait()
          send('mousemove', (by * step) / 4, 1)
        }
        await wait()
        send('mouseup', by, 0)
      }
      const main = document.querySelector('main')
      const handleUp = ({ clientX, clientY }: MouseEvent) => {
        place = { clientX, clientY }
        const observer = new MutationObserver(() => {
          const [first, ...others] = document.querySelectorAll(`main [data-entry="${entryId}"]`)
          if (others.length > 0 || first?.textContent.includes(text) !== true) return
          observer.disconnect()
          void dragAgain()
        })
        if (main) observer.observe(main, { subtree: true, childList: true, characterData: true })
      }
      window.addEventListener('mouseup', handleUp, { once: true })
    },
    { entryId, text, by },
  )

/** What the service worker sends when a notification is tapped */
const tapNotification = (page: Page, path: string) =>
  page.evaluate((path) => {
    const data = { type: 'OPEN_PATH', path }
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data }))
  }, path)
/** The list of all items cannot be read, but single items can. */
const LIST_URL = /\/rest\/v1\/items\?(?!.*[?&]id=eq\.)/

const EXAM_BEFORE = ['12-28 09:00', '12-29 09:00', '12-30 09:00', '12-31 09:00']

test.describe('the popover of an occurrence', () => {
  test('has all fields, and closes without a question when nothing was changed', async ({ page }) => {
    const { requests } = await open(page)
    await openEntry(page, GARDEN, '2026-12-30')
    await expect(field(page, 'Title')).toHaveValue('Garden club')
    const summary = popover(page).getByRole('button', { name: /^Date and time/ })
    await expect(summary).toHaveAccessibleName(
      'Date and time: Dec 30, 2026, All day, Repeats every week on Wed and Sat',
    )
    await summary.click()
    await expect(field(page, 'Start date')).toHaveValue('Dec 30, 2026')
    await expect(field(page, 'Repeat')).toHaveValue('weekly')
    await expect(field(page, 'End Repeat')).toHaveValue('never')
    const days = popover(page).getByRole('group', { name: 'Repeat on' }).getByRole('button')
    await expect(days).toHaveCount(7)
    await expect(days.and(page.locator('[aria-pressed=true]'))).toHaveText(['W', 'S'])
    await expect(field(page, 'Wednesday')).toHaveAttribute('aria-disabled', 'true')
    await page.locator('h1').click()
    await expect(popover(page)).toHaveCount(0)
    await expect(scopes(page)).toHaveCount(0)
    expect(requests.join()).not.toMatch(/edit_occurrence|save_item/)
  })

  test('only the open occurrence shows the change, and Cancel keeps everything', async ({ page }) => {
    const { countEdits } = await open(page)
    await openEntry(page, EXAM, '2026-12-29')
    await field(page, 'Title').fill('Oral exam')
    await expand(page)
    await field(page, 'Start time').fill('13')
    await field(page, 'Start time').press('Tab')
    await expect.poll(() => listPlaces(page, 'Oral exam')).toEqual(['12-29 13:00'])
    expect(await listPlaces(page, 'Mock exam')).toEqual(EXAM_BEFORE.filter((place) => !place.includes('12-29')))

    // The click on another item is forgotten with Cancel.
    await entry(page, READING, '2026-12-28').click()
    await expect(scopes(page)).toBeVisible()
    await expect(page.locator('dialog[open]')).toHaveCount(1)
    await press(scopes(page), 'Cancel')
    await expect(scopes(page)).toHaveCount(0)
    await expect(field(page, 'Title')).toHaveValue('Oral exam')
    await expect(field(page, 'Start time')).toHaveValue('13:00')
    await expect(field(page, 'End time')).toHaveValue('14:30')
    await expect(popover(page).getByRole('checkbox', { name: /^Completed/ })).toHaveCount(0)
    expect(countEdits()).toBe(0)
  })

  const outside: Record<string, (page: Page) => Promise<void>> = {
    'another item': (page) => entry(page, READING, '2026-12-30').click(),
    'an empty place': (page) => page.locator('h1').click(),
    'another view': (page) =>
      page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Month' }).click(),
    Return: (page) => page.keyboard.press('Enter'),
    Back: async (page) => {
      await page.goBack()
    },
  }
  for (const [name, leave] of Object.entries(outside)) {
    test(`is left through ${name}, which goes on after the answer`, async ({ page }) => {
      const { tables, countEdits } = await open(page)
      await openEntry(page, EXAM, '2026-12-29')
      await field(page, 'Title').fill('Oral exam')
      await leave(page)
      await press(scopes(page), THIS)
      if (name === 'another item') await expect(field(page, 'Title')).toHaveValue('Reading')
      else await expect(popover(page)).toHaveCount(0)
      await expect(page).toHaveURL(
        {
          'another item': `/items/${READING}?occurrence=2026-12-30`,
          'another view': '/month/2026-12-29',
        }[name] ?? WEEK,
      )
      expect(countEdits()).toBe(1)
      expect(findTitle(tables, 'Oral exam')).toMatchObject([
        { rrule: null, start_at: instant('2026-12-29T09:00:00+07:00') },
      ])
      expect(getItem(tables, EXAM).title).toBe('Mock exam')
    })
  }

  test('Escape asks about discarding, and shortcuts wait for the question', async ({ page }) => {
    const { tables } = await open(page)
    const before = structuredClone(tables)
    await openEntry(page, EXAM, '2026-12-29')
    await field(page, 'Title').fill('Oral exam')
    await page.keyboard.press('Enter')
    await expect(scopes(page)).toBeVisible()
    for (const key of ['m', 't', 'Delete', 'Backspace', 'n']) await page.keyboard.press(key)
    await expect(page).toHaveURL(`/items/${EXAM}?occurrence=2026-12-29`)
    await page.keyboard.press('Escape')
    await expect(scopes(page)).toHaveCount(0)
    await expect(field(page, 'Title')).toBeFocused()
    await page.keyboard.press('Escape')
    const discard = page.getByRole('dialog', { name: /discard your changes/ })
    await press(discard, 'Discard Changes')
    await expect(popover(page)).toHaveCount(0)
    await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(EXAM_BEFORE)
    expect(tables).toEqual(before)
  })

  test('the question is a small panel in the middle, and a click beside it is no answer', async ({
    page,
  }) => {
    await open(page)
    await openEntry(page, EXAM, '2026-12-29')
    await field(page, 'Title').fill('Oral exam')
    await page.keyboard.press('Enter')
    await expect(async () => {
      const { x, y } = await getCenter(scopes(page))
      expect(x).toBeCloseTo(SIZE.width / 2, -1)
      expect(y).toBeCloseTo(SIZE.height / 2, -1)
    }).toPass()
    await expect(scopes(page).getByRole('button')).toHaveText([THIS, FUTURE, 'Cancel'])
    await page.mouse.click(20, 20)
    await expect(scopes(page)).toBeVisible()
  })

  const KEYS = { first: '2026-12-28', middle: '2026-12-30', completed: '2026-12-29', last: '2026-12-31' }
  for (const [name, key] of Object.entries(KEYS)) {
    for (const scope of ['This Task Only', 'All Future Tasks']) {
      test(`saves the ${name} one for ${scope}`, async ({ page }) => {
        const { tables } = await open(page)
        await openEntry(page, READING, key)
        await field(page, 'Title').fill('Chapter')
        await page.keyboard.press('Enter')
        await press(scopes(page, 'task'), `Save for ${scope}`)
        await expect(popover(page)).toHaveCount(0)
        const all = Object.values(KEYS).sort()
        const isMeant = (other: string) => (scope === 'This Task Only' ? other === key : other >= key)
        const toPlaces = (keys: string[]) => keys.map((other) => `${other.slice(5)} all day`)
        await expect.poll(() => listPlaces(page, 'Chapter')).toEqual(toPlaces(all.filter(isMeant)))
        expect(await listPlaces(page, 'Reading')).toEqual(
          toPlaces(all.filter((other) => !isMeant(other))),
        )
        const done = tables.occurrence_states.filter(({ completed_at }) => completed_at !== null)
        const isDone = ({ is_cancelled }: { is_cancelled: boolean }) => !is_cancelled
        expect(done.filter(isDone)).toMatchObject([{ completed_at: COMPLETED_AT }])
      })
    }
  }

  test('another rule is only for all future, and a wrong end keeps it open', async ({ page }) => {
    const { tables } = await open(page)
    await openEntry(page, GARDEN, '2026-12-30')
    await expand(page)
    await field(page, 'Saturday').click()
    await field(page, 'Friday').click()
    await field(page, 'End Repeat').selectOption('On Date')
    await expect(field(page, 'End Repeat date')).toHaveValue('Jan 27, 2027')
    await field(page, 'End Repeat date').fill('12/1/2026')
    await page.locator('h1').click()
    await expect(popover(page).getByRole('alert')).toContainText('must not end before the start')
    await field(page, 'End Repeat date').fill('1/8/2027')
    await field(page, 'End Repeat date').press('Enter')
    await expect(scopes(page).getByRole('button')).toHaveText([FUTURE, 'Cancel'])
    await press(scopes(page), FUTURE)
    await expect(popover(page)).toHaveCount(0)
    expect(findTitle(tables, 'Garden club')).toMatchObject([
      { rrule: 'FREQ=WEEKLY;BYDAY=WE,SA;UNTIL=20261229' },
      { rrule: 'FREQ=WEEKLY;BYDAY=WE,FR;UNTIL=20270108', start_date: '2026-12-30' },
    ])
  })

  test('a date of the end that is being typed does not get lost', async ({ page }) => {
    await open(page)
    await openEntry(page, EXAM, '2026-12-29')
    await expand(page)
    await field(page, 'End Repeat date').fill('nonsense')
    await page.keyboard.press('Enter')
    await expect(popover(page).getByRole('alert')).toContainText('Type a date such as')
    await expect(field(page, 'End Repeat date')).toBeFocused()
    // The first one closes the small month.
    await field(page, 'End Repeat date').press('Escape')
    await field(page, 'End Repeat date').press('Escape')
    await expect(field(page, 'End Repeat date')).toHaveValue('Dec 31, 2026')
  })

  test('choosing Repeat shows all occurrences, also of a new item', async ({ page }) => {
    const { tables, countEdits } = await open(page, '/month/2026-12-09')
    await openEntry(page, BOTANY, 'single')
    await expand(page)
    await field(page, 'Repeat').selectOption('Every Day')
    await expect(entry(page, BOTANY, '2026-12-10')).toBeVisible()
    await expect(entry(page, BOTANY, 'single')).toHaveCount(0)
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    await expect(scopes(page)).toHaveCount(0)
    expect(getItem(tables, BOTANY).rrule).toBe('FREQ=DAILY')

    await page.goto('/month/2026-12-23')
    await expect(page.locator('[data-entry]').first()).toBeVisible()
    await page.keyboard.press('n')
    await field(page, 'Title').fill('Swimming')
    await expand(page)
    await field(page, 'Repeat').selectOption('Every Week')
    const swimming = page.getByRole('main').locator('[data-entry]').filter({ hasText: 'Swimming' })
    await expect.poll(() => swimming.count()).toBeGreaterThan(1)
    await page.keyboard.press('Enter')
    await expect(popover(page)).toHaveCount(0)
    expect(findTitle(tables, 'Swimming')).toMatchObject([{ rrule: 'FREQ=WEEKLY;BYDAY=WE' }])
    expect(countEdits()).toBe(0)
  })

  test('a form from the narrow window shows only its occurrence too', async ({ page }) => {
    await open(page)
    await page.setViewportSize(PHONE)
    await page.goto(`/items/${EXAM}/edit?occurrence=2026-12-30`)
    await page.getByLabel('Title', { exact: true }).fill('Oral exam')
    await page.setViewportSize(SIZE)
    await expect(field(page, 'Title')).toHaveValue('Oral exam')
    await expect(entry(page, EXAM, '2026-12-30')).toContainText('Oral exam')
    await expect(page.getByRole('main').getByText('Oral exam')).toHaveCount(1)
    await expect(entry(page, EXAM, '2026-12-31')).toContainText('Mock exam')
  })

  for (const label of [THIS, FUTURE]) {
    test(`never shows an occurrence twice or at its old place while saving: ${label}`, async ({
      page,
    }) => {
      const { tables } = await open(page)
      await openEntry(page, EXAM, '2026-12-29')
      await expand(page)
      await field(page, 'Start time').fill('13')
      await field(page, 'Start time').press('Tab')
      await expect(entry(page, EXAM, '2026-12-29')).toContainText('13:00')
      // Every state of the page counts, also one that shows for a moment only.
      await page.evaluate((live) => {
        const log = window as Window & { places?: string[] }
        const main = document.querySelector('main')
        if (!main) return
        const places = (log.places = [] as string[])
        const read = () => {
          const texts = [...main.querySelectorAll(`[data-entry]${live}`)]
            .map((element) => element.textContent)
            .filter((text) => text.includes('Mock exam'))
            .map((text) => /\d\d:\d\d/.exec(text)?.[0] ?? '')
            .sort()
            .join(' ')
          if (places.at(-1) !== texts) places.push(texts)
        }
        read()
        new MutationObserver(read).observe(main, {
          subtree: true,
          childList: true,
          characterData: true,
        })
      }, LIVE)
      await field(page, 'Title').press('Enter')
      await press(scopes(page), label)
      await expect(popover(page)).toHaveCount(0)
      const after = label === THIS ? '09:00 09:00 09:00 13:00' : '09:00 13:00 13:00 13:00'
      const during = '09:00 09:00 09:00 13:00'
      await expect
        .poll(() => page.evaluate(() => (window as Window & { places?: string[] }).places?.at(-1)))
        .toBe(after)
      const places = await page.evaluate(() => (window as Window & { places?: string[] }).places)
      expect(places).toEqual(during === after ? [during] : [during, after])
      expect(findTitle(tables, 'Mock exam')).toHaveLength(2)
    })

    test(`a failure keeps it open, and leaves nothing half done: ${label}`, async ({ page }) => {
      const { tables } = await open(page)
      const before = structuredClone(tables)
      await openEntry(page, EXAM, '2026-12-29')
      await field(page, 'Title').fill('Oral exam')
      let fails = true
      await page.route(EDIT_URL, (route) => (fails ? route.abort() : route.fallback()))
      await entry(page, READING, '2026-12-30').click()
      await press(scopes(page), label)
      await expect(popover(page).getByRole('alert')).toContainText('Check your connection')
      await expect(field(page, 'Title')).toHaveValue('Oral exam')
      expect(tables).toEqual(before)
      fails = false
      await field(page, 'Title').press('Enter')
      await press(scopes(page), label)
      await expect(popover(page)).toHaveCount(0)
      expect(findTitle(tables, 'Oral exam')).toHaveLength(1)
    })

    test(`a lost answer shows and saves it once: ${label}`, async ({ page }) => {
      const { tables } = await open(page)
      await openEntry(page, EXAM, '2026-12-29')
      await field(page, 'Title').fill('Oral exam')
      await expand(page)
      await field(page, 'Start time').fill('13')
      await loseAnswer(page, 'edit_occurrence')
      await field(page, 'Start time').press('Enter')
      await press(scopes(page), label)
      await expect(popover(page).getByRole('alert')).toContainText('Check your connection')
      await page.unroute(EDIT_URL)
      const read = page.waitForResponse(/\/rest\/v1\/occurrence_states/)
      await page.evaluate(() => {
        document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
      })
      await read
      // The series has arrived, and what was saved does not show beside what is open.
      const count = label === THIS ? 1 : 3
      await expect.poll(async () => (await listPlaces(page, 'Oral exam')).length).toBe(count)
      await page.waitForTimeout(200)
      expect(await listPlaces(page, 'Oral exam')).toHaveLength(count)
      await field(page, 'Title').press('Enter')
      await press(scopes(page), label)
      await expect(popover(page)).toHaveCount(0)
      expect(findTitle(tables, 'Oral exam')).toHaveLength(1)
      await expect.poll(async () => (await listPlaces(page, 'Oral exam')).length).toBe(count)
    })
  }

  test('a change by another device', async ({ page }) => {
    const { tables } = await open(page)
    await openEntry(page, EXAM, '2026-12-29')
    changeElsewhere(getItem(tables, EXAM), { location: 'Hall 5' })
    await field(page, 'Title').fill('Oral exam')
    await page.keyboard.press('Enter')
    await press(scopes(page), THIS)
    await expect(popover(page).getByRole('alert')).toContainText('changed on another device')
    await popover(page).getByRole('button', { name: 'Load New Version' }).click()
    await expect(field(page, 'Location')).toHaveValue('Hall 5')
    await expect(field(page, 'Title')).toHaveValue('Oral exam')
    await field(page, 'Title').press('Enter')
    await press(scopes(page), THIS)
    await expect(popover(page)).toHaveCount(0)
    expect(findTitle(tables, 'Oral exam')).toMatchObject([{ location: 'Hall 5', rrule: null }])
  })

  test('without changes, it follows another device', async ({ page }) => {
    const { tables } = await open(page)
    await openEntry(page, EXAM, '2026-12-29')
    changeElsewhere(getItem(tables, EXAM), { title: 'Moved exam' })
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })
    await expect(field(page, 'Title')).toHaveValue('Moved exam')
    await expand(page)
    await expect(field(page, 'Start date')).toHaveValue('Dec 29, 2026')
  })

  test('its circle completes only this one', async ({ page }) => {
    const { tables } = await open(page)
    await openEntry(page, READING, '2026-12-30')
    const circle = popover(page).getByRole('checkbox', { name: 'Completed: Reading' })
    await expect(circle).not.toBeChecked()
    await circle.click()
    await expect(circle).toBeChecked()
    await expect
      .poll(() => tables.occurrence_states.map(({ occurrence_key }) => occurrence_key).sort())
      .toEqual(['2026-12-29', '2026-12-30'])
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
  })

  test('another day of the same series, opened by a notification, is what it changes', async ({
    page,
  }) => {
    // As after the first notification. The second one opens at the same place in the history.
    const { tables } = await open(page, `/items/${READING}?occurrence=2026-12-29`)
    await expect(popover(page)).toContainText('Dec 29')
    await tapNotification(page, `/items/${READING}?occurrence=2026-12-30`)
    await expect(popover(page)).toContainText('Dec 30')
    const circle = popover(page).getByRole('checkbox', { name: 'Completed: Reading' })
    await expect(circle).not.toBeChecked()
    await circle.click()
    const readStates = () =>
      tables.occurrence_states.map(
        (state) => `${state.occurrence_key} ${state.is_cancelled ? 'deleted' : 'done'}`,
      )
    await expect.poll(readStates).toEqual(['2026-12-29 done', '2026-12-30 done'])
    await popover(page).getByRole('button', { name: 'Delete Task' }).click()
    await press(deletion(page, 'task'), 'Delete This Task Only')
    await expect(popover(page)).toHaveCount(0)
    expect(readStates()).toEqual(['2026-12-29 done', '2026-12-30 deleted'])
  })

  for (const label of [THIS, FUTURE]) {
    test(`a notification for another day waits for the changes: ${label}`, async ({ page }) => {
      const { tables } = await open(page, `/items/${EXAM}?occurrence=2026-12-29`)
      await field(page, 'Title').fill('Oral exam')
      await tapNotification(page, `/items/${EXAM}?occurrence=2026-12-30`)
      await press(scopes(page), 'Cancel')
      await expect(field(page, 'Title')).toHaveValue('Oral exam')
      await expect(page).toHaveURL(`/items/${EXAM}?occurrence=2026-12-29`)
      await tapNotification(page, `/items/${EXAM}?occurrence=2026-12-30`)
      await press(scopes(page), label)
      await expect(popover(page)).toContainText('Dec 30')
      await expect(field(page, 'Title')).toHaveValue(label === THIS ? 'Mock exam' : 'Oral exam')
      expect(findTitle(tables, 'Oral exam')).toHaveLength(1)
      // It is a form of its own, which can be saved too.
      await field(page, 'Title').fill('Last exam')
      await field(page, 'Title').press('Enter')
      await press(scopes(page), THIS)
      await expect(popover(page)).toHaveCount(0)
      expect(findTitle(tables, 'Last exam')).toMatchObject([
        { start_at: instant('2026-12-30T09:00:00+07:00'), rrule: null },
      ])
    })
  }

  test('changes in a narrow window do not follow to another day', async ({ page }) => {
    const { tables } = await open(page, `/items/${EXAM}?occurrence=2026-12-29`)
    const before = structuredClone(tables)
    await field(page, 'Title').fill('Oral exam')
    await page.setViewportSize(PHONE)
    const title = page.getByLabel('Title', { exact: true })
    await expect(title).toHaveValue('Oral exam')
    await tapNotification(page, `/items/${EXAM}?occurrence=2026-12-30`)
    await press(page.getByRole('dialog', { name: /discard your changes/ }), 'Discard Changes')
    await expect(title).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Mock exam' })).toBeVisible()
    await expect(page.getByText('Wednesday, Dec 30, 2026')).toBeVisible()
    expect(tables).toEqual(before)
  })

  for (const [key, date, clicked, opened] of [
    // The popover covers the days after the item.
    ['2026-12-29', 'Dec 29, 2026', '2026-12-31', 'Dec 31'],
    ['2026-12-29', 'Dec 28, 2026', '2026-12-31', 'Dec 30'],
    // The item stays the same one, and all of its days move.
    ['2026-12-28', 'Dec 29, 2026', '2026-12-31', 'Jan 1'],
    // It has moved behind the end.
    ['2026-12-29', 'Dec 30, 2026', '2027-01-02', null],
  ] as const) {
    test(`a click on ${clicked} finds it after ${key} and all later ones went to ${date}`, async ({
      page,
    }) => {
      await open(page, WEEK, '20270102')
      await openEntry(page, EXAM, key)
      await field(page, 'Title').fill('Oral exam')
      await expand(page)
      await field(page, 'Start date').fill(date)
      await field(page, 'Start date').press('Tab')
      await entry(page, EXAM, clicked).click()
      await press(scopes(page), FUTURE)
      if (opened === null) {
        await expect(popover(page)).toHaveCount(0)
        await expect(page).toHaveURL(WEEK)
        await page.waitForTimeout(300)
        await expect(popover(page)).toHaveCount(0)
        return
      }
      await expect(
        popover(page).getByRole('button', { name: `Date and time: ${opened}` }),
      ).toBeVisible()
      await expect(field(page, 'Title')).toHaveValue('Oral exam')
      await page.keyboard.press('Escape')
      await expect(popover(page)).toHaveCount(0)
      await expect(page).toHaveURL(WEEK)
    })
  }
})

test.describe('deleting', () => {
  for (const way of ['button', 'key'] as const) {
    for (const key of ['2026-12-28', '2026-12-29', '2026-12-31']) {
      for (const label of ['Delete This Task Only', 'Delete All Future Tasks']) {
        test(`with the ${way}: ${label} at ${key}`, async ({ page }) => {
          const { tables } = await open(page)
          const read = () => ({
            rrule: getItem(tables, READING).rrule,
            isDeleted: getItem(tables, READING).deleted_at !== null,
            states: tables.occurrence_states.filter(({ is_cancelled }) => !is_cancelled),
          })
          const before = structuredClone(read())
          const places = await listPlaces(page, 'Reading')
          await openEntry(page, READING, key)
          if (way === 'button') {
            await popover(page).getByRole('button', { name: 'Delete Task' }).click()
          } else {
            await page.keyboard.press('Backspace')
            await expect(deletion(page, 'task')).toHaveCount(0)
            await page.keyboard.press('Escape')
            await expect(popover(page)).toHaveCount(0)
            await page.keyboard.press('Backspace')
          }
          await press(deletion(page, 'task'), 'Cancel')
          await expect(deletion(page, 'task')).toHaveCount(0)
          expect(await listPlaces(page, 'Reading')).toEqual(places)
          if (way === 'button') {
            await expect(popover(page).getByRole('button', { name: 'Delete Task' })).toBeFocused()
            await popover(page).getByRole('button', { name: 'Delete Task' }).click()
          } else await page.keyboard.press('Delete')
          await press(deletion(page, 'task'), label)
          await expect(popover(page)).toHaveCount(0)
          const isLeft = (place: string) =>
            label === 'Delete This Task Only'
              ? !place.startsWith(key.slice(5))
              : place < key.slice(5)
          await expect.poll(() => listPlaces(page, 'Reading')).toEqual(places.filter(isLeft))
          await undo(page).click()
          await expect.poll(() => listPlaces(page, 'Reading')).toEqual(places)
          expect(read()).toEqual(before)
        })
      }
    }
  }

  test('a failure brings it back', async ({ page }) => {
    const { tables } = await open(page)
    const before = structuredClone(tables)
    await openEntry(page, EXAM, '2026-12-29')
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await page.route(DELETE_URL, (route) => route.abort())
    await page.keyboard.press('Backspace')
    await press(deletion(page), 'Delete This Event Only')
    await expect(page.getByText(/could not be/i).first()).toBeVisible()
    await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(EXAM_BEFORE)
    expect(tables).toEqual(before)
  })

  test('the answer is lost', async ({ page }) => {
    const { tables } = await open(page)
    await openEntry(page, EXAM, '2026-12-29')
    await loseAnswer(page, 'delete_occurrence')
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await press(deletion(page), 'Delete This Event Only')
    const left = EXAM_BEFORE.filter((place) => !place.includes('12-29'))
    await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(left)
    await expect(popover(page)).toHaveCount(0)
    await undo(page).click()
    await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(EXAM_BEFORE)
    expect(tables.occurrence_states.filter(({ is_cancelled }) => is_cancelled)).toEqual([])
  })

  test('what another device has changed already is not deleted here', async ({ page }) => {
    const { tables } = await open(page)
    await openEntry(page, EXAM, '2026-12-29')
    const exam = getItem(tables, EXAM)
    changeElsewhere(exam, {})
    tables.occurrence_states.push({
      item_id: EXAM,
      occurrence_key: '2026-12-29',
      completed_at: null,
      is_cancelled: true,
    })
    tables.items.push({
      ...exam,
      id: `${ITEM}ff`,
      title: 'Their exam',
      rrule: null,
      start_at: '2026-12-29T09:00:00+07:00',
      end_at: '2026-12-29T10:30:00+07:00',
    })
    const before = structuredClone(tables)
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await press(deletion(page), 'Delete This Event Only')
    await expect(
      page.getByText('The event was changed or deleted on another device.'),
    ).toBeVisible()
    await expect(undo(page)).toHaveCount(0)
    await expect.poll(() => listPlaces(page, 'Their exam')).toEqual(['12-29 09:00'])
    expect(tables).toEqual(before)
  })

  for (const [save, label, isDeleted] of [
    [THIS, 'Delete This Event Only', true],
    [FUTURE, 'Delete All Future Events', true],
    // The later ones are in another item than the open one, so nobody knows what is meant.
    [THIS, 'Delete All Future Events', false],
  ] as const) {
    test(`after a lost answer and Discard: ${save}, ${label}`, async ({ page }) => {
      const { tables } = await open(page)
      await openEntry(page, EXAM, '2026-12-29')
      await field(page, 'Title').fill('Oral exam')
      await page.route(LIST_URL, (route) => route.abort())
      await loseAnswer(page, 'edit_occurrence')
      await field(page, 'Title').press('Enter')
      await press(scopes(page), save)
      await expect(popover(page).getByRole('alert')).toContainText('Check your connection')
      await page.keyboard.press('Escape')
      await press(page.getByRole('dialog', { name: /discard your changes/ }), 'Discard Changes')
      await expect(popover(page)).toHaveCount(0)
      const before = structuredClone(tables)
      await page.keyboard.press('Backspace')
      await press(deletion(page), label)
      if (!isDeleted) {
        await expect(page.getByText(/was changed on another device/)).toBeVisible()
        expect(tables).toEqual(before)
        // It shows what the server has, although the list could not be read.
        await expect.poll(() => listPlaces(page, 'Oral exam')).toEqual(['12-29 09:00'])
        expect(await listPlaces(page, 'Mock exam')).toHaveLength(3)
        return
      }
      await expect(undo(page)).toBeVisible()
      expect(findTitle(tables, 'Oral exam')).toHaveLength(0)
      const left = EXAM_BEFORE.filter((place) =>
        save === THIS ? !place.includes('12-29') : place.includes('12-28'),
      )
      await expect.poll(() => listPlaces(page, 'exam')).toEqual(left)
      await undo(page).click()
      await expect.poll(() => listPlaces(page, 'exam')).toEqual(EXAM_BEFORE)
      expect(findTitle(tables, 'Oral exam')).toHaveLength(1)
    })
  }

  test('all later ones, after a lost answer has given them to another item', async ({ page }) => {
    const { tables } = await open(page)
    await openEntry(page, EXAM, '2026-12-29')
    await field(page, 'Title').fill('Oral exam')
    await page.route(LIST_URL, (route) => route.abort())
    await loseAnswer(page, 'edit_occurrence')
    await field(page, 'Title').press('Enter')
    await press(scopes(page), FUTURE)
    await expect(popover(page).getByRole('alert')).toContainText('Check your connection')
    await page.keyboard.press('Escape')
    await press(page.getByRole('dialog', { name: /discard your changes/ }), 'Discard Changes')
    await expect(popover(page)).toHaveCount(0)
    const before = structuredClone(tables)
    await openEntry(page, EXAM, '2026-12-30')
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await press(deletion(page), 'Delete All Future Events')
    await expect(page.getByText(/was changed on another device/)).toBeVisible()
    expect(tables).toEqual(before)
  })

  test('Undo does not bring back the neighbour after the series has moved', async ({ page }) => {
    const { tables } = await open(page)
    tables.occurrence_states.push({
      item_id: EXAM,
      occurrence_key: '2026-12-29',
      completed_at: null,
      is_cancelled: true,
    })
    await page.reload()
    await openEntry(page, EXAM, '2026-12-30')
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await page.keyboard.press('Backspace')
    await press(deletion(page), 'Delete This Event Only')
    await expect(entry(page, EXAM, '2026-12-30')).toHaveCount(0)
    const from = await getCenter(entry(page, EXAM, '2026-12-28'))
    await drag(page, from, { x: await getDayWidth(page) })
    await press(scopes(page), FUTURE)
    await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(['12-29 09:00'])
    await undo(page).click()
    await expect(page.getByText('The event could not be restored.')).toBeVisible()
    expect(await listPlaces(page, 'Mock exam')).toEqual(['12-29 09:00'])
    expect(tables.occurrence_states.filter(({ item_id }) => item_id === EXAM)).toHaveLength(2)
  })
})

test.describe('dragging an occurrence', () => {
  test('for this one, and Cancel puts it back', async ({ page }) => {
    const { tables, countEdits } = await open(page)
    await drag(page, await getCenter(entry(page, EXAM, '2026-12-29')), { y: 2 * HOUR_PX })
    await expect(scopes(page)).toBeVisible()
    const moved = ['12-28 09:00', '12-29 11:00', '12-30 09:00', '12-31 09:00']
    expect(await listPlaces(page, 'Mock exam')).toEqual(moved)
    await press(scopes(page), 'Cancel')
    await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(EXAM_BEFORE)
    expect(countEdits()).toBe(0)

    await drag(page, await getCenter(entry(page, EXAM, '2026-12-29')), { y: 2 * HOUR_PX })
    await press(scopes(page), THIS)
    await expect.poll(() => findTitle(tables, 'Mock exam').length).toBe(2)
    await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(moved)
    expect(findTitle(tables, 'Mock exam')[1]).toMatchObject({
      rrule: null,
      start_at: instant('2026-12-29T11:00:00+07:00'),
      end_at: instant('2026-12-29T12:30:00+07:00'),
    })
  })

  test('for all future, to another day', async ({ page }) => {
    const { tables } = await open(page)
    const from = await getCenter(entry(page, GARDEN, '2026-12-30'))
    await drag(page, from, { x: await getDayWidth(page) })
    await press(scopes(page), FUTURE)
    await expect.poll(() => findTitle(tables, 'Garden club').length).toBe(2)
    expect(findTitle(tables, 'Garden club')).toMatchObject([
      { rrule: 'FREQ=WEEKLY;BYDAY=WE,SA;UNTIL=20261229' },
      { rrule: 'FREQ=WEEKLY;BYDAY=TH,SU', start_date: '2026-12-31' },
    ])
    await expect.poll(() => listPlaces(page, 'Garden club')).toEqual(['12-31 all day'])
  })

  test('both edges', async ({ page }) => {
    const { tables } = await open(page, '/day/2026-12-30')
    const box = await entry(page, EXAM, '2026-12-30').boundingBox()
    if (!box) throw new Error('Not visible')
    const x = box.x + box.width / 2
    await drag(page, { x, y: box.y + box.height - 1 }, { y: HOUR_PX })
    await press(scopes(page), 'Cancel')
    await expect(entry(page, EXAM, '2026-12-30')).toContainText(/09:00.*10:30/)
    await drag(page, { x, y: box.y + box.height - 1 }, { y: HOUR_PX })
    await press(scopes(page), THIS)
    await expect.poll(() => findTitle(tables, 'Mock exam')[1]?.end_at).toBe(
      instant('2026-12-30T11:30:00+07:00'),
    )
  })

  test('an event over several days in the month, and between whole days and times', async ({
    page,
  }) => {
    const { tables } = await open(page, '/month/2027-01-11')
    const id = `${ITEM}14`
    Object.assign(getItem(tables, id), { rrule: 'FREQ=YEARLY', rev: 9 })
    await page.reload()
    const trip = entry(page, id, '2027-01-11')
    await expect(trip).toBeVisible()
    const box = await trip.boundingBox()
    if (!box) throw new Error('Not visible')
    const day = await page.getByRole('main').locator('[data-date="2027-01-12"]').boundingBox()
    const width = day?.width ?? NaN
    await drag(page, { x: box.x + box.width - 2, y: box.y + box.height / 2 }, { x: width })
    await press(scopes(page), THIS)
    await expect
      .poll(() => findTitle(tables, 'Winter trip'))
      .toMatchObject([
        { rrule: 'FREQ=YEARLY' },
        { rrule: null, start_date: '2027-01-11', end_date: '2027-01-15' },
      ])

    await page.goto(WEEK)
    const from = await getCenter(entry(page, EXAM, '2026-12-29'))
    const to = await getCenter(entry(page, GARDEN, '2026-12-30'))
    await drag(page, from, { y: to.y - from.y })
    await press(scopes(page), FUTURE)
    await expect
      .poll(() => findTitle(tables, 'Mock exam')[1])
      .toMatchObject({ all_day: true, start_date: '2026-12-29', rrule: 'FREQ=DAILY;UNTIL=20261231' })
  })

  test('a failure and a change by another device bring it back', async ({ page }) => {
    const { tables } = await open(page)
    const before = structuredClone(tables)
    await page.route(EDIT_URL, (route) => route.abort())
    await drag(page, await getCenter(entry(page, EXAM, '2026-12-29')), { y: HOUR_PX })
    await press(scopes(page), THIS)
    await expect(page.getByText(/not be saved/i).first()).toBeVisible()
    await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(EXAM_BEFORE)
    expect(tables).toEqual(before)
    await page.unroute(EDIT_URL)

    changeElsewhere(getItem(tables, EXAM), { title: 'Other exam' })
    await drag(page, await getCenter(entry(page, EXAM, '2026-12-29')), { y: HOUR_PX })
    await press(scopes(page), FUTURE)
    await expect(page.getByText(/changed on another device/)).toBeVisible()
    await expect.poll(() => listPlaces(page, 'Other exam')).toEqual(EXAM_BEFORE)
  })

  test('again right after the drop, it asks once for the last place', async ({ page }) => {
    const { tables, countEdits } = await open(page)
    const from = await getCenter(entry(page, EXAM, '2026-12-29'))
    await dragAgainAtOnce(page, `${EXAM} 2026-12-29`, '10:00', HOUR_PX)
    await drag(page, from, { y: HOUR_PX })
    await expect(scopes(page)).toBeVisible()
    await expect
      .poll(() => listPlaces(page, 'Mock exam'))
      .toEqual(EXAM_BEFORE.map((place) => place.replace('12-29 09', '12-29 11')))
    await expect(page.locator('dialog[open]')).toHaveCount(1)
    await press(scopes(page), THIS)
    await expect(scopes(page)).toHaveCount(0)
    await expect.poll(() => countEdits()).toBe(1)
    expect(findTitle(tables, 'Mock exam')[1]?.start_at).toBe(instant('2026-12-29T11:00:00+07:00'))
    await expect(page.getByText(/another device/)).toHaveCount(0)
  })

  test('right back to where it came from, it asks nothing', async ({ page }) => {
    const { countEdits } = await open(page)
    const from = await getCenter(entry(page, EXAM, '2026-12-29'))
    await dragAgainAtOnce(page, `${EXAM} 2026-12-29`, '10:00', -HOUR_PX)
    await drag(page, from, { y: HOUR_PX })
    await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(EXAM_BEFORE)
    await page.waitForTimeout(200)
    await expect(scopes(page)).toHaveCount(0)
    expect(countEdits()).toBe(0)
    // It can be dragged again.
    await drag(page, from, { y: HOUR_PX })
    await expect(scopes(page)).toBeVisible()
  })

  test('an item without repeats again right after the drop', async ({ page }) => {
    const { tables, requests } = await open(page)
    // Saved in between, as with a quick server, or while the first request is still on its way
    for (const isHeld of [false, true]) {
      const { promise, resolve } = Promise.withResolvers<undefined>()
      const url = `${SUPABASE_URL}/rest/v1/rpc/save_item`
      if (isHeld) {
        await page.route(url, async (route) => {
          await promise
          await route.fallback()
        })
      }
      const id = `${ITEM}12`
      const hour = isHeld ? 16 : 14
      await dragAgainAtOnce(page, `${id} single`, `${hour + 1}:00`, HOUR_PX)
      await drag(page, await getCenter(entry(page, id, 'single').getByText('Poster')), { y: HOUR_PX })
      await expect.poll(() => listPlaces(page, 'Poster')).toEqual([`12-29 ${hour + 2}:00`])
      if (isHeld) await page.waitForTimeout(100)
      resolve(undefined)
      await expect
        .poll(() => getItem(tables, id).start_at)
        .toBe(instant(`2026-12-29T${hour + 2}:00:00+07:00`))
      expect(await listPlaces(page, 'Poster')).toEqual([`12-29 ${hour + 2}:00`])
    }
    expect(requests.filter((name) => name.endsWith('/save_item')).length).toBeGreaterThan(3)
    await expect(page.getByText(/another device/)).toHaveCount(0)
  })

  test('the moved one is still selected, and its key deletes it', async ({ page }) => {
    const { tables } = await open(page)
    await openEntry(page, EXAM, '2026-12-29')
    await drag(page, await getCenter(entry(page, EXAM, '2026-12-29')), { y: HOUR_PX })
    await press(scopes(page), THIS)
    await expect.poll(() => findTitle(tables, 'Mock exam').length).toBe(2)
    await expect(page.getByRole('main').locator('[data-selected]')).toContainText('10:00')
    await page.keyboard.press('Backspace')
    await expect.poll(() => findTitle(tables, 'Mock exam').length).toBe(1)
    await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(
      EXAM_BEFORE.filter((place) => !place.includes('12-29')),
    )
  })

  for (const way of ['a click', 'a notification']) {
    test(`the same day is another one after the series has moved: ${way}`, async ({ page }) => {
      const { tables } = await open(page, WEEK, '20270102')
      await openEntry(page, EXAM, '2026-12-30')
      await page.keyboard.press('Escape')
      await expect(popover(page)).toHaveCount(0)
      const from = await getCenter(entry(page, EXAM, '2026-12-28'))
      await drag(page, from, { x: await getDayWidth(page) })
      await press(scopes(page), FUTURE)
      await expect(entry(page, EXAM, '2026-12-28')).toHaveCount(0)
      await expect(page.getByRole('main').locator('[data-selected]')).toHaveAttribute(
        'data-entry',
        `${EXAM} 2026-12-31`,
      )
      if (way === 'a click') await openEntry(page, EXAM, '2026-12-30')
      else await tapNotification(page, `/items/${EXAM}?occurrence=2026-12-30`)
      await expect(popover(page)).toContainText('Dec 30')
      await page.keyboard.press('Escape')
      await expect(popover(page)).toHaveCount(0)
      // Backspace counts only when the page of the new address is drawn.
      await expect(
        page.locator(`[role=button]:focus [data-entry="${EXAM} 2026-12-30"]`),
      ).toHaveCount(1)
      await page.keyboard.press('Backspace')
      await press(deletion(page), 'Delete This Event Only')
      await expect
        .poll(() => tables.occurrence_states.filter(({ is_cancelled }) => is_cancelled))
        .toMatchObject([{ item_id: EXAM, occurrence_key: '2026-12-30' }])
    })
  }

  const leavingWays: Record<string, (page: Page) => Promise<void>> = {
    'the key of Tasks': (page) => page.keyboard.press('t'),
    'the key of the search': (page) => page.keyboard.press('/'),
    // Its click can come before the question, too.
    Settings: (page) =>
      page.evaluate(() => {
        document.querySelector<HTMLElement>('a[href="/settings"]')?.click()
      }),
    'a narrow window': async (page) => {
      await page.setViewportSize(PHONE)
      await expect(page.locator('[data-layout="mac"]')).toHaveCount(0)
      await page.setViewportSize(SIZE)
    },
  }
  for (const [name, leave] of Object.entries(leavingWays)) {
    test(`a drop with ${name} in the same moment leaves nothing on its way`, async ({ page }) => {
      const { tables, countEdits } = await open(page)
      await drag(page, await getCenter(entry(page, EXAM, '2026-12-29')), { y: HOUR_PX })
      await leave(page)
      await page.waitForTimeout(500)
      await expect(scopes(page)).toHaveCount(0)
      expect(countEdits()).toBe(0)
      // Not with a reload, which would forget everything
      if (name === 'the key of Tasks') await page.keyboard.press('t')
      else if (name !== 'a narrow window') await page.goBack()
      await expect.poll(() => listPlaces(page, 'Mock exam')).toEqual(EXAM_BEFORE)
      const id = `${ITEM}12`
      await drag(page, await getCenter(entry(page, id, 'single').getByText('Poster')), { y: HOUR_PX })
      await expect.poll(() => getItem(tables, id).start_at).toBe(instant('2026-12-29T15:00:00+07:00'))
    })
  }
})

test.describe('after the series has moved by a day', () => {
  const moveAll = async (page: Page, id: string, kind = 'event') => {
    // Beside the circle of a task
    const from = await getCenter(entry(page, id, '2026-12-28'))
    await drag(page, from, { x: await getDayWidth(page) })
    const label = kind === 'task' ? 'Save for All Future Tasks' : FUTURE
    await press(scopes(page, kind), label)
  }
  /** Before the answer, the dragged one shows beside the one that was on this day. */
  const waitForAnswer = (page: Page) =>
    expect
      .poll(() => listPlaces(page, 'Mock exam'))
      .toEqual(['01-01 09:00', '01-02 09:00', '12-29 09:00', '12-30 09:00', '12-31 09:00'])
  /** The server saves at once, and its answer comes when the test calls the function that this gives. */
  async function holdMove(page: Page) {
    await page.evaluate(() => {
      const send = window.fetch.bind(window)
      window.fetch = async (input, init) => {
        const response = await send(input, init)
        const url = input instanceof Request ? input.url : String(input)
        if (url.endsWith('/rpc/edit_occurrence')) {
          await new Promise((resolve) => {
            window.addEventListener('test-answer', resolve, { once: true })
          })
        }
        return response
      }
    })
    return () => page.evaluate(() => window.dispatchEvent(new Event('test-answer')))
  }
  const listStates = (tables: Tables) =>
    tables.occurrence_states.map((state) => `${state.occurrence_key} ${state.completed_at}`)
  const COMPLETION_URL = `${SUPABASE_URL}/rest/v1/rpc/set_occurrence_completed`

  test('deleting an occurrence selects no other one', async ({ page }) => {
    const { tables } = await open(page, WEEK, '20270102')
    await moveAll(page, EXAM)
    await waitForAnswer(page)
    await openEntry(page, EXAM, '2026-12-30')
    await popover(page).getByRole('button', { name: 'Delete Event' }).click()
    await press(deletion(page), 'Delete This Event Only')
    await expect(entry(page, EXAM, '2026-12-30')).toHaveCount(0)
    await expect(popover(page)).toHaveCount(0)
    await expect(undo(page)).toBeVisible()
    await expect(page.getByRole('main').locator('[data-selected]')).toHaveCount(0)
    await expect(page.locator(`[role=button]:focus [data-entry^="${EXAM}"]`)).toHaveCount(0)
    await page.keyboard.press('Backspace')
    await expect(deletion(page)).toHaveCount(0)
    expect(tables.occurrence_states.filter(({ is_cancelled }) => is_cancelled)).toHaveLength(1)
  })

  test('details of an occurrence that another device deletes stay with it', async ({ page }) => {
    const { tables } = await open(page, WEEK, '20270102')
    await moveAll(page, EXAM)
    await waitForAnswer(page)
    await page.setViewportSize(PHONE)
    await tapNotification(page, `/items/${EXAM}?occurrence=2026-12-30`)
    const heading = page.getByRole('heading', { name: 'Mock exam' })
    await expect(heading).toBeVisible()
    tables.occurrence_states.push({
      item_id: EXAM,
      occurrence_key: '2026-12-30',
      completed_at: null,
      is_cancelled: true,
    })
    changeElsewhere(getItem(tables, EXAM), {})
    // The list can still be on its way after the move, from before the other device.
    await expect(async () => {
      await page.evaluate(() => {
        document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
      })
      await expect(page.getByText('This item no longer exists.')).toBeVisible({ timeout: 500 })
    }).toPass({ timeout: 10_000 })
    await expect(page).toHaveURL(/occurrence=2026-12-30$/)
  })

  for (const isCompleted of [false, true]) {
    test(`a tap before the answer goes to its occurrence, completed before: ${isCompleted}`, async ({
      page,
    }) => {
      const { tables } = await open(page)
      const [state] = tables.occurrence_states
      if (!state) throw new Error('No state')
      // A second one, which has to stay when the first one is taken back
      tables.occurrence_states = isCompleted
        ? [state, { ...state, occurrence_key: '2026-12-30' }]
        : []
      await page.reload()
      const answer = await holdMove(page)
      await moveAll(page, READING, 'task')
      await expect.poll(() => getItem(tables, READING).start_date).toBe('2026-12-29')
      const circle = (key: string) => entry(page, READING, key).getByRole('checkbox')
      await circle('2026-12-30').click()
      // It shows at once, where it was tapped.
      await expect(circle('2026-12-30')).toBeChecked({ checked: !isCompleted })
      await answer()
      await expect(circle('2026-12-31')).toBeChecked({ checked: !isCompleted })
      await expect
        .poll(() => tables.occurrence_states.map(({ occurrence_key }) => occurrence_key))
        .toEqual([isCompleted ? '2026-12-30' : '2026-12-31'])
    })
  }

  test('Retry of a tap before the answer goes to its occurrence', async ({ page }) => {
    const { tables } = await open(page)
    await page.keyboard.press('t')
    await page.getByRole('button', { name: 'Completed', exact: true }).click()
    await page.getByRole('checkbox', { name: 'Completed: Reading' }).click()
    await expect.poll(() => listStates(tables)).toEqual([])
    await page.route(COMPLETION_URL, (route) => route.abort())
    await undo(page).click()
    const retry = page.getByRole('button', { name: 'Retry', exact: true })
    await expect(retry).toBeVisible()
    await page.unroute(COMPLETION_URL)
    await page.keyboard.press('t')
    await expect(entry(page, READING, '2026-12-28')).toBeVisible()
    await expect(page.locator('[data-ghost]')).toHaveCount(0)
    const answer = await holdMove(page)
    await moveAll(page, READING, 'task')
    await expect.poll(() => getItem(tables, READING).start_date).toBe('2026-12-29')
    await retry.click()
    await answer()
    // It was the one of the 29th, which is on the 30th now.
    await expect.poll(() => listStates(tables)).toEqual([`2026-12-30 ${COMPLETED_AT}`])
  })
})
