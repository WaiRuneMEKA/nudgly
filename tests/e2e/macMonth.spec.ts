import { expect, test, type Locator, type Page } from '@playwright/test'
import { createSampleData, type Tables } from './sampleData.ts'
import { mockSupabase, startSignedIn } from './supabase.ts'

test.use({
  viewport: { width: 1440, height: 901 },
  timezoneId: 'Asia/Bangkok',
  // Requests that pass through a service worker do not reach the mock in WebKit.
  serviceWorkers: 'block',
})

test.beforeEach(async ({ context, page }) => {
  await startSignedIn(context)
  await page.clock.setFixedTime(new Date('2026-12-23T05:20:00Z'))
})

async function open(page: Page, path: string, change?: (tables: Tables) => void) {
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
const instant = (text: string) => new Date(text).toISOString()
const entry = (page: Page, number: number) => page.locator(`[data-entry^="${getId(number)}"]`)
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const cell = (page: Page, date: string) => page.getByRole('main').locator(`[data-date="${date}"]`)
const scroller = (page: Page) => page.getByRole('main').locator('[data-scroller]')

async function getBox(target: Locator) {
  const box = await target.boundingBox()
  if (!box) throw new Error('Not visible')
  return box
}
async function getCenter(target: Locator) {
  const { x, y, width, height } = await getBox(target)
  return { x: x + width / 2, y: y + height / 2 }
}

/** Within half a pixel, as other drawn weeks round their heights in another way. */
async function expectInPlace(target: Locator, before: { x: number; y: number }) {
  const { x, y } = await getBox(target)
  expect(x).toBeCloseTo(before.x, 0)
  expect(y).toBeCloseTo(before.y, 0)
}

/** The scroll position in weeks */
const getTop = (page: Page) =>
  scroller(page).evaluate((element) => element.scrollTop / (element.clientHeight / 6))
/** The first day that can be seen, once nothing moves */
async function getFirstDay(page: Page) {
  let before = -1
  await expect(async () => {
    const top = await getTop(page)
    const isStill = top === before
    before = top
    expect(isStill).toBe(true)
    // At a week, and not somewhere in one
    expect(Math.abs(top - Math.round(top))).toBeLessThan(0.01)
  }).toPass({ intervals: [250] })
  return scroller(page).evaluate((element) => {
    const { left, top } = element.getBoundingClientRect()
    const day = document.elementFromPoint(left + 20, top + 60)?.closest('[data-date]')
    return day?.getAttribute('data-date')
  })
}
/** Scrolls smoothly by whole weeks. */
async function scroll(page: Page, weeks: number) {
  await getFirstDay(page)
  const start = Math.round(await getTop(page))
  await scroller(page).evaluate((element, weeks) => {
    element.scrollBy({ top: (weeks * element.clientHeight) / 6, behavior: 'smooth' })
  }, weeks)
  await expect.poll(async () => Math.abs((await getTop(page)) - start - weeks)).toBeLessThan(0.01)
}

test.describe('scrolling a month', () => {
  test('the weeks move with the scrolling, and come to rest at a week', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    expect(await getFirstDay(page)).toBe('2026-11-29')
    const { before, after } = await scroller(page).evaluate((element) => {
      const day = element.querySelector('[data-date="2026-12-16"]')
      const getY = () => day?.getBoundingClientRect().y ?? NaN
      const before = getY()
      const after: number[] = []
      for (let count = 0; count < 5; count++) {
        element.scrollTop += 10
        after.push(getY())
      }
      return { before, after }
    })
    // Pixel by pixel, and not by months
    after.forEach((y, index) => {
      expect(Math.abs(before - y - 10 * (index + 1))).toBeLessThan(1)
    })
    // Less than half a week is enough to go on to the next one.
    expect(await getFirstDay(page)).toBe('2026-12-06')
    await expect(heading(page)).toHaveText('December 2026')
    await expect(page).toHaveURL('/month/2026-12-23')
  })

  test('follows the wheel', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    expect(await getFirstDay(page)).toBe('2026-11-29')
    const start = await getTop(page)
    await page.mouse.move(800, 500)
    await page.mouse.wheel(0, 60)
    await expect.poll(() => getTop(page)).toBeGreaterThan(start)
    // Far less than a month
    expect(await getFirstDay(page)).toBe('2026-12-06')
    await page.mouse.wheel(0, -60)
    await expect.poll(() => getTop(page)).toBeLessThan(start + 1)
    expect(await getFirstDay(page)).toBe('2026-11-29')
  })

  test('the title, the days and the address follow the month with the most room', async ({
    page,
  }) => {
    await open(page, '/month/2026-12-29')
    const outside = (date: string) => cell(page, date).locator('[data-outside]')
    await expect(outside('2027-01-01')).toHaveCount(1)
    await expect(outside('2026-12-31')).toHaveCount(0)
    await scroll(page, 3)
    // The weeks stay where they are.
    expect(await getFirstDay(page)).toBe('2026-12-20')
    await expect(heading(page)).toHaveText('January 2027')
    await expect(page).toHaveURL('/month/2027-01-01')
    await expect(outside('2027-01-01')).toHaveCount(0)
    await expect(outside('2026-12-31')).toHaveCount(1)
    await page.waitForTimeout(300)
    expect(await getFirstDay(page)).toBe('2026-12-20')

    // Today is in the month that comes back.
    await scroll(page, -4)
    expect(await getFirstDay(page)).toBe('2026-11-22')
    await expect(heading(page)).toHaveText('December 2026')
    await expect(page).toHaveURL('/month/2026-12-23')

    await scroll(page, 4)
    await expect(page).toHaveURL('/month/2027-01-01')
    await page.reload()
    await expect(heading(page)).toHaveText('January 2027')
    expect(await getFirstDay(page)).toBe('2026-12-27')
  })

  test('the arrows, Today and the small month go to the first week', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await scroll(page, 1)
    expect(await getFirstDay(page)).toBe('2026-12-06')
    // The address is the same already.
    await page.getByRole('button', { name: 'Today' }).click()
    await expect.poll(() => getTop(page).then(Math.round)).toBe(await getWeek(page, '2026-11-29'))
    expect(await getFirstDay(page)).toBe('2026-11-29')

    await scroll(page, 3)
    await expect(page).toHaveURL('/month/2027-01-01')
    await page.getByRole('button', { name: 'Next month', exact: true }).click()
    await expect(page).toHaveURL('/month/2027-02-01')
    await expect(heading(page)).toHaveText('February 2027')
    await expect.poll(() => getFirstDay(page)).toBe('2027-01-31')

    const small = page.getByRole('region', { name: 'Mini calendar' })
    await expect(small).toContainText('February 2027')
    await small.getByRole('button', { name: 'Wednesday, February 24, 2027' }).click()
    await expect(page).toHaveURL('/month/2027-02-24')
    await expect(heading(page)).toHaveText('February 2027')
    expect(await getFirstDay(page)).toBe('2027-01-31')
  })

  test('every quick step counts', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    for (let count = 0; count < 7; count++) await page.keyboard.press('ArrowRight')
    await expect(heading(page)).toHaveText('July 2027')
    await expect(page).toHaveURL('/month/2027-07-01')
    await expect.poll(() => getFirstDay(page)).toBe('2027-06-27')
    // All before the page is drawn again
    await page.evaluate(() => {
      const button = document.querySelector<HTMLElement>('[aria-label="Previous month"]')
      for (let count = 0; count < 5; count++) button?.click()
    })
    await expect(heading(page)).toHaveText('February 2027')
    await expect(page).toHaveURL('/month/2027-02-01')
    await expect.poll(() => getFirstDay(page)).toBe('2027-01-31')
  })

  test('many years away', async ({ page }) => {
    await open(page, '/month/2026-12-23', (tables) => {
      const base = getItem(tables, 2)
      tables.items.push({
        ...base,
        id: getId(50),
        title: 'Far away',
        start_at: '2041-05-15T03:00:00Z',
        end_at: '2041-05-15T04:00:00Z',
      })
    })
    const weeks = (Date.UTC(2041, 4, 5) - Date.UTC(2026, 10, 29)) / 604_800_000
    await scroller(page).evaluate((element, weeks) => {
      element.scrollTop += (weeks * element.clientHeight) / 6
    }, weeks)
    await expect(heading(page)).toHaveText('May 2041')
    await expect(page).toHaveURL('/month/2041-05-01')
    expect(await getFirstDay(page)).toBe('2041-05-05')
    await expect(entry(page, 50)).toBeInViewport()
    await expect(cell(page, '2041-06-15')).toBeInViewport()

    // The first and the last weeks of all
    await page.goto('/month/1900-01-01')
    expect(await getFirstDay(page)).toBe('1899-12-31')
    await page.goto('/month/2199-12-01')
    await expect(heading(page)).toHaveText('December 2199')
    await expect(cell(page, '2199-12-31')).toBeInViewport()
  })

  test('going back to the month shows its first week', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await scroll(page, 3)
    await expect(page).toHaveURL('/month/2027-01-01')
    await page.keyboard.press('w')
    await expect(page).toHaveURL('/week/2027-01-01')
    await expect(scroller(page)).toHaveCount(0)
    await page.goBack()
    await expect(scroller(page)).toHaveCount(1)
    await expect(heading(page)).toHaveText('January 2027')
    expect(await getFirstDay(page)).toBe('2026-12-27')
  })

  test('another size of the window keeps the first week', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await scroll(page, 1)
    expect(await getFirstDay(page)).toBe('2026-12-06')
    for (const [width, height] of [
      [1200, 700],
      [1500, 1000],
    ] as const) {
      await page.setViewportSize({ width, height })
      await expect
        .poll(async () => (await getBox(cell(page, '2026-12-13'))).height)
        .toBeCloseTo((await getBox(scroller(page))).height / 6 - 1, 0)
      expect(await getFirstDay(page)).toBe('2026-12-06')
    }
    await expect(page).toHaveURL('/month/2026-12-23')
  })

  test('a message does not change the height of the weeks', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    const before = await getBox(cell(page, '2026-12-16'))
    await entry(page, 9).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete Event' }).click()
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible()
    await page.waitForTimeout(300)
    expect(await getBox(cell(page, '2026-12-16'))).toEqual(before)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(entry(page, 9)).toHaveCount(1)
  })

  test('an item opens where it is, and nothing scrolls below it', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await scroll(page, 3)
    expect(await getFirstDay(page)).toBe('2026-12-20')
    await expect(page).toHaveURL('/month/2027-01-01')
    // It is on a day of the month before.
    const before = await getBox(entry(page, 6))
    await entry(page, 6).click()
    const popover = page.getByRole('dialog', { name: 'Event Details' })
    await expect(popover).toBeVisible()
    await page.waitForTimeout(400)
    await expectInPlace(entry(page, 6), before)
    // Beside the item
    const box = await getBox(popover)
    expect(box.x).toBeLessThan(before.x + before.width + 30)
    expect(box.y).toBeLessThan(before.y + before.height)
    expect(box.y + box.height).toBeGreaterThan(before.y)

    await page.mouse.move(1200, 700)
    await page.mouse.wheel(0, 400)
    await page.waitForTimeout(400)
    await expectInPlace(entry(page, 6), before)
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)
    await expect(page).toHaveURL('/month/2027-01-01')
    expect(await getFirstDay(page)).toBe('2026-12-20')
  })

  test('an item is dragged to the right day after scrolling', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-23')
    await scroll(page, 2)
    expect(await getFirstDay(page)).toBe('2026-12-13')
    const from = await getCenter(entry(page, 17))
    const to = await getCenter(cell(page, '2027-01-12'))
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 40, from.y + 40, { steps: 5 })
    await page.mouse.move(to.x, to.y, { steps: 5 })
    await page.mouse.up()
    await expect
      .poll(() => getItem(tables, 17).start_at)
      .toBe(instant('2027-01-12T13:00:00+07:00'))
    const day = await getBox(cell(page, '2027-01-12'))
    const item = await getBox(entry(page, 17))
    expect(item.x).toBeGreaterThanOrEqual(day.x)
    expect(item.y).toBeGreaterThan(day.y)
    expect(item.y).toBeLessThan(day.y + day.height)
    expect(await getFirstDay(page)).toBe('2026-12-13')
  })

  test('holding an item at the edge brings the next weeks', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-23')
    const from = await getCenter(entry(page, 17))
    const area = await getBox(scroller(page))
    const start = await getTop(page)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x, from.y + 60, { steps: 5 })
    await page.mouse.move(from.x, area.y + area.height - 8, { steps: 5 })
    await expect.poll(() => getTop(page)).toBeGreaterThan(start + 1.9)
    // Away from the edge, it stops.
    await page.mouse.move(from.x, area.y + area.height / 2, { steps: 3 })
    const first = (await getFirstDay(page)) ?? ''
    // On Friday of the first week, instead of a Thursday
    const day = area.width / 7
    await page.mouse.move(from.x + day, area.y + 0.5 * (area.height / 6), { steps: 3 })
    await page.mouse.up()
    const target = new Date(Date.parse(first) + 5 * 86_400_000).toISOString().slice(0, 10)
    await expect
      .poll(() => getItem(tables, 17).start_at)
      .toBe(instant(`${target}T13:00:00+07:00`))
    expect(await getFirstDay(page)).toBe(first)
  })

  test('the list of a busy day closes', async ({ page }) => {
    await open(page, '/month/2026-12-23', (tables) => {
      const base = getItem(tables, 9)
      for (let index = 0; index < 8; index++) {
        tables.items.push({ ...base, id: getId(40 + index), title: `Extra ${index}` })
      }
    })
    await page.getByRole('button', { name: /\d+ more…$/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.mouse.move(400, 800)
    await page.mouse.wheel(0, 60)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})

/** An item on every day, so that there is one wherever the calendar is */
function addDaily(tables: Tables) {
  const base = getItem(tables, 6)
  for (let index = 0; index < 400; index++) {
    const start = Date.UTC(2026, 8, 1 + index, 3)
    tables.items.push({
      ...base,
      id: getId(1000 + index),
      title: `Daily ${index}`,
      start_at: new Date(start).toISOString(),
      end_at: new Date(start + 3_600_000).toISOString(),
    })
  }
}

/** A place in the middle rows with an item of every day, or null. Dragging leaves some days without one. */
const getDailyPlace = (page: Page) =>
  page.evaluate(() => {
    for (let column = 1; column < 6; column++) {
      const x = 236 + 172 * (column + 0.5)
      for (let y = 330; y < 630; y += 4) {
        const item = document.elementFromPoint(x, y)?.closest('[data-entry]')
        if (item?.textContent.includes('Daily')) return { x, y }
      }
    }
    return null
  })

/** Drags the item that is there one day to the right and to another week, after holding it for a while. */
async function dragDaily(page: Page, tables: Tables, hold: number, during?: () => Promise<void>) {
  let isDone = false
  // An item can have moved away just before the press.
  for (let count = 0; count < 5 && !isDone; count++) {
    isDone = await tryDrag(page, tables, hold, during)
  }
  expect(isDone).toBe(true)
}
async function tryDrag(page: Page, tables: Tables, hold: number, during?: () => Promise<void>) {
  let place = await getDailyPlace(page)
  // Items are hidden until they have their place.
  for (let count = 0; count < 100 && !place; count++) {
    await page.waitForTimeout(20)
    place = await getDailyPlace(page)
  }
  if (!place) throw new Error('No item')
  const { x, y } = place
  // Listens before the press, which would otherwise overtake it.
  const target = await page.evaluateHandle(() => {
    const target: { id: string | null } = { id: null }
    const handle = (event: MouseEvent) => {
      const item = event.target instanceof Element ? event.target.closest('[data-entry]') : null
      const id = item?.textContent.includes('Daily') ? item.getAttribute('data-entry') : null
      target.id = id?.split(' ')[0] ?? null
    }
    window.addEventListener('mousedown', handle, { capture: true, once: true })
    return target
  })
  await page.mouse.move(x, y)
  await page.mouse.down()
  const id = await target.evaluate(({ id }) => id)
  if (id === null) {
    await page.mouse.up()
    // As long as a quick hand needs
    await page.waitForTimeout(100)
    return false
  }
  await page.waitForTimeout(hold)
  await during?.()
  const to = { x: x + 172, y: y + 100 }
  await page.mouse.move(x + 60, y + 40, { steps: 3 })
  await page.mouse.move(to.x, to.y, { steps: 5 })
  const day = await page.evaluate(({ x, y }) => {
    const elements = document.elementsFromPoint(x, y)
    return elements.find((e) => e.matches('[data-date]'))?.getAttribute('data-date')
  }, to)
  const getStart = () => tables.items.find((item) => item.id === id)?.start_at
  const before = getStart()
  await page.mouse.up()
  // When the press comes while other weeks are being drawn, no drag starts, and nothing may be saved.
  for (let count = 0; count < 20 && getStart() === before; count++) await page.waitForTimeout(50)
  if (getStart() === before) return false
  expect(getStart(), `held for ${hold} ms`).toBe(instant(`${day}T10:00:00+07:00`))
  return true
}

test.describe('pressing while a month scrolls', () => {
  // Every pause and every hold is another moment of the scrolling and of the drawing after it.
  const HOLDS = [0, 300, 450, 1000]

  test('an item is saved on the day below the mouse after the wheel', async ({ page }) => {
    test.setTimeout(90_000)
    const { tables } = await open(page, '/month/2026-12-23', addDaily)
    for (const pause of [40, 120, 300]) {
      for (const hold of HOLDS) {
        await getFirstDay(page)
        await page.mouse.move(800, 500)
        await page.mouse.wheel(0, 100)
        await page.waitForTimeout(pause)
        await dragDaily(page, tables, hold)
      }
    }
  })

  test('an item is saved on the day below the mouse after the arrows', async ({ page }) => {
    test.setTimeout(90_000)
    const { tables } = await open(page, '/month/2026-12-23', addDaily)
    for (const steps of [1, 2, 3]) {
      for (const pause of [50, 150, 250]) {
        await getFirstDay(page)
        // There and back
        const key = pause === 150 ? 'ArrowLeft' : 'ArrowRight'
        for (let step = 0; step < steps; step++) await page.keyboard.press(key)
        await page.waitForTimeout(pause)
        await dragDaily(page, tables, pause === 150 ? 450 : 0)
      }
    }
  })

  test('the end of an item is saved on the day below the mouse', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-23', (tables) => {
      const base = getItem(tables, 6)
      // Two days in every week
      for (let index = 0; index < 20; index++) {
        const getDay = (day: number) =>
          new Date(Date.UTC(2026, 9, 11 + index * 7 + day)).toISOString().slice(0, 10)
        tables.items.push({
          ...base,
          ...{ id: getId(1000 + index), title: `Long ${index}`, all_day: true },
          ...{ start_at: null, end_at: null, start_date: getDay(3), end_date: getDay(4) },
        })
      }
    })
    await getFirstDay(page)
    await page.mouse.move(800, 500)
    // Before the wheel, as the scrolling can be over when the next line runs.
    const start = await page.locator('main [data-scroller]').evaluate(({ scrollTop }) => scrollTop)
    await page.mouse.wheel(0, 100)
    const place = await page.evaluate(async (start) => {
      // Just when it has come to rest, before the weeks around it are drawn
      const scroller = document.querySelector('main [data-scroller]')
      if (!scroller) return null
      let last: number | undefined
      let isAtWeek = false
      // It also stands still between the wheel and the way to the next week.
      for (let still = 0; still < 4 || last === start || !isAtWeek; ) {
        await new Promise(requestAnimationFrame)
        still = scroller.scrollTop === last ? still + 1 : 0
        last = scroller.scrollTop
        const week = scroller.clientHeight / 6
        isAtWeek = Math.abs(last - Math.round(last / week) * week) < 1
      }
      for (const item of document.querySelectorAll('main [data-entry]')) {
        const { right, y, height } = item.getBoundingClientRect()
        const isShown = getComputedStyle(item).visibility === 'visible'
        if (item.textContent.startsWith('Long') && isShown && y > 350 && y < 600) {
          return { id: item.getAttribute('data-entry')?.split(' ')[0], x: right, y: y + height / 2 }
        }
      }
      return null
    }, start)
    if (!place) throw new Error('No item')
    await page.mouse.move(place.x - 1, place.y)
    await page.mouse.down()
    await page.waitForTimeout(1000)
    await page.mouse.move(place.x + 60, place.y, { steps: 5 })
    await page.mouse.move(place.x + 90, place.y + 5, { steps: 3 })
    const day = await page.evaluate(
      ({ x, y }) =>
        document
          .elementsFromPoint(x + 90, y + 5)
          .find((e) => e.matches('[data-date]'))
          ?.getAttribute('data-date'),
      place,
    )
    await page.mouse.up()
    await expect
      .poll(() => tables.items.find(({ id }) => id === place.id)?.end_date)
      .toBe(day)
  })

  test('an item can be held anywhere', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-23')
    const { width } = await getBox(cell(page, '2026-12-17'))
    // Its middle counts, wherever the mouse is.
    for (const [hold, way, day] of [
      [8, 100, '2026-12-18'],
      [width - 12, -100, '2026-12-17'],
      [width / 2, 100, '2026-12-18'],
    ] as const) {
      const item = await getBox(entry(page, 17))
      const box = await getBox(cell(page, day === '2026-12-17' ? '2026-12-18' : '2026-12-17'))
      const [x, y] = [box.x + hold, item.y + item.height / 2]
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + way, y, { steps: 8 })
      await page.mouse.up()
      await expect.poll(() => getItem(tables, 17).start_at).toBe(instant(`${day}T13:00:00+07:00`))
      await expect(cell(page, day).locator(`[data-entry^="${getId(17)}"]`)).toBeVisible()
    }
  })

  test('nothing moves below a button that is down', async ({ page }) => {
    await open(page, '/month/2026-12-23', addDaily)
    await getFirstDay(page)
    await page.mouse.move(800, 500)
    await page.mouse.wheel(0, 250)
    await page.waitForTimeout(100)
    await page.mouse.down()
    await page.waitForTimeout(100)
    const top = await getTop(page)
    const drawn = () => page.locator('main [data-date]').first().getAttribute('data-date')
    const first = await drawn()
    await page.waitForTimeout(1500)
    expect(await getTop(page)).toBe(top)
    expect(await drawn()).toBe(first)
    await page.mouse.up()
    // It comes to rest afterwards.
    await getFirstDay(page)
  })

  for (const isSame of [true, false]) {
    test(`the answer to a move comes while ${isSame ? 'the same' : 'another'} item is held`, async ({
      page,
    }) => {
      const { tables } = await open(page, '/month/2026-12-23', addDaily)
      await getFirstDay(page)
      const { promise, resolve } = Promise.withResolvers<undefined>()
      let saves = 0
      await page.route('**/rpc/save_item', async (route) => {
        if (route.request().method() === 'POST' && saves++ === 0) await promise
        await route.fallback()
      })
      const from = await getCenter(entry(page, 17))
      const to = await getCenter(cell(page, '2026-12-22'))
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y, { steps: 8 })
      await page.mouse.up()
      await expect.poll(() => saves).toBe(1)
      const answer = async () => {
        resolve(undefined)
        await expect
          .poll(() => getItem(tables, 17).start_at)
          .toBe(instant('2026-12-22T13:00:00+07:00'))
        await page.waitForTimeout(500)
      }
      if (isSame) {
        const from = await getCenter(entry(page, 17))
        const to = await getCenter(cell(page, '2026-12-30'))
        await page.mouse.move(from.x, from.y)
        await page.mouse.down()
        await answer()
        await page.mouse.move(to.x, to.y, { steps: 8 })
        await page.mouse.up()
        await expect
          .poll(() => getItem(tables, 17).start_at)
          .toBe(instant('2026-12-30T13:00:00+07:00'))
      } else {
        await dragDaily(page, tables, 0, answer)
        expect(getItem(tables, 17).start_at).toBe(instant('2026-12-22T13:00:00+07:00'))
      }
      await expect(page.getByRole('alert')).toHaveCount(0)
    })
  }

  test('an item opens while the month is changing', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await getFirstDay(page)
    const row = (await getBox(scroller(page))).height / 6
    const length = await page.evaluate(() => history.length)
    await page.mouse.move(800, 500)
    await page.mouse.wheel(0, row * 2.6)
    await expect(heading(page)).toHaveText('January 2027')
    const { x, y } = await getCenter(entry(page, 9))
    await page.mouse.click(x, y)
    await expect(page.getByRole('dialog', { name: 'Event Details' })).toBeVisible()
    await page.waitForTimeout(1000)
    await expect(page).toHaveURL(/\/items\//)
    expect(await page.evaluate(() => history.length)).toBe(length + 1)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL('/month/2027-01-01')
  })
})

test.describe('the weeks out of sight', () => {
  /** WebKit only goes to buttons with Alt, as Safari does. */
  const getTab = () => (test.info().project.name === 'webkit' ? 'Alt+Tab' : 'Tab')
  /** Where the focus is: at an item in sight, at one out of sight, at something else or at nothing */
  const getFocus = (page: Page) =>
    page.evaluate(() => {
      const { activeElement } = document
      if (!activeElement || activeElement.matches('body, [data-layer]')) return 'nothing'
      const area = activeElement.closest('[data-scroller]')?.getBoundingClientRect()
      if (!area) return 'something else'
      const { top, bottom } = activeElement.getBoundingClientRect()
      return top >= area.top && bottom <= area.bottom ? 'in sight' : 'out of sight'
    })

  test('Tab goes to the items in sight, and leaves the month after them', async ({ page }) => {
    await open(page, '/month/2026-12-23', addDaily)
    expect(await getFirstDay(page)).toBe('2026-11-29')
    await page.getByRole('button', { name: 'Next month', exact: true }).focus()
    await page.keyboard.press(getTab())
    // There can be other buttons before the first item.
    while ((await getFocus(page)) === 'something else') await page.keyboard.press(getTab())
    expect(await getFocus(page)).toBe('in sight')
    const first = page.locator('[role=row]:has(:focus) [data-date]').first()
    await expect(first).toHaveAttribute('data-date', '2026-11-29')
    let count = 0
    while ((await getFocus(page)) === 'in sight') {
      expect(++count).toBeLessThan(150)
      await page.keyboard.press(getTab())
    }
    expect(count).toBeGreaterThan(20)
    expect(await getFocus(page)).not.toBe('out of sight')
    expect(await getFirstDay(page)).toBe('2026-11-29')
    await expect(page).toHaveURL('/month/2026-12-23')
  })

  test('Tab goes on in sight when the item with the focus was scrolled away', async ({ page }) => {
    await open(page, '/month/2026-12-23', addDaily)
    await getFirstDay(page)
    await entry(page, 17).locator('xpath=ancestor::*[@role="button"]').focus()
    await scroll(page, 4)
    const first = await getFirstDay(page)
    await page.keyboard.press(getTab())
    expect(await getFocus(page)).toBe('in sight')
    expect(await getFirstDay(page)).toBe(first)
  })

  test('the focus stays at its item when other weeks are drawn', async ({ page }) => {
    await open(page, '/month/2026-12-23', addDaily)
    await getFirstDay(page)
    // In the last row, so that it stays drawn
    const last = page.getByRole('main').locator('[role=row]:has([data-date="2027-01-05"])')
    await last.locator('[role=button][tabindex="0"]').first().focus()
    const focused = () =>
      page.evaluate(() =>
        document.activeElement?.querySelector('[data-entry]')?.getAttribute('data-entry'),
      )
    const before = await focused()
    expect(before).toBeTruthy()
    const drawn = () => page.locator('main [data-date]').first().getAttribute('data-date')
    const first = await drawn()
    for (let count = 0; count < 4 && (await drawn()) === first; count++) await scroll(page, 3)
    expect(await drawn()).not.toBe(first)
    await expect.poll(focused).toBe(before)
  })

  test('screen readers find only the weeks in sight', async ({ page }) => {
    await open(page, '/month/2026-12-23', addDaily)
    const weeks = page.getByRole('main').getByRole('row', { name: /^Week/ })
    await expect(weeks).toHaveCount(6)
    await scroll(page, 5)
    await expect(weeks).toHaveCount(6)
    await expect(weeks.first().locator('[data-date="2027-01-03"]')).toHaveCount(1)
  })

  test('Backspace does not delete an item that was scrolled away', async ({ page }) => {
    const { requests } = await open(page, '/month/2026-12-23')
    await getFirstDay(page)
    await entry(page, 2).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(() => getFocus(page)).toBe('in sight')
    await scroll(page, 5)
    await page.keyboard.press('Backspace')
    await page.waitForTimeout(500)
    expect(requests.filter((request) => request.includes('delete'))).toEqual([])
    await scroll(page, -5)
    await expect(entry(page, 2)).toBeVisible()
    // The address follows the scrolling, and a key to delete does not wait for its page.
    await expect(page).toHaveURL('/month/2026-12-23')
    // In sight again, it is meant.
    await page.keyboard.press('Backspace')
    await expect(entry(page, 2)).toHaveCount(0)
  })
})

test('a month without a date in the address stays where it is at midnight', async ({ page }) => {
  await open(page, '/month/2026-12-23')
  await page.goto('/')
  await expect(page.locator('[data-entry]').first()).toBeVisible()
  await scroll(page, 1)
  expect(await getFirstDay(page)).toBe('2026-12-06')
  await expect(page).toHaveURL('/')
  await page.clock.setFixedTime(new Date('2026-12-23T17:00:05Z'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByRole('main').locator('[aria-current=date]')).toHaveAttribute(
    'data-date',
    '2026-12-24',
  )
  await page.waitForTimeout(500)
  expect(await getFirstDay(page)).toBe('2026-12-06')
  // Asked for, it still goes to the first week.
  await page.getByRole('button', { name: 'Today' }).click()
  await expect.poll(() => getFirstDay(page)).toBe('2026-11-29')
})

test('a month without a date in the address goes on to the next one at midnight', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T16:59:00Z'))
  await open(page, '/month/2026-12-31')
  await page.goto('/')
  await expect.poll(() => getFirstDay(page)).toBe('2026-11-29')
  await page.clock.setFixedTime(new Date('2026-12-31T17:00:05Z'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(() => getFirstDay(page)).toBe('2026-12-27')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('January 2027')
  await expect(page).toHaveURL('/')
})

test('with reduced motion, the weeks at the edge come without a way', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, '/month/2026-12-23')
  await getFirstDay(page)
  const from = await getCenter(entry(page, 17))
  const area = await getBox(scroller(page))
  const start = await getTop(page)
  await scroller(page).evaluate((element) => {
    element.addEventListener('scroll', () => {
      const top = element.scrollTop / (element.clientHeight / 6)
      if (Math.abs(top - Math.round(top)) > 0.01) element.dataset.between = String(top)
    })
  })
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x, from.y + 60, { steps: 5 })
  await page.mouse.move(from.x, area.y + area.height - 8, { steps: 5 })
  await expect.poll(() => getTop(page)).toBeGreaterThan(start + 1.9)
  await expect(scroller(page)).not.toHaveAttribute('data-between', /./)
  await page.keyboard.press('Escape')
  await page.mouse.up()
})

/** The position that a week has at the top, from the one that is there now */
async function getWeek(page: Page, date: string) {
  const first = (await getFirstDay(page)) ?? ''
  const top = Math.round(await getTop(page))
  return top + (Date.parse(date) - Date.parse(first)) / 604_800_000
}

test.describe('highlighting a calendar', () => {
  const name = (page: Page, text: string) =>
    page.getByRole('button', { name: `Highlight ${text}` })
  const opacity = (page: Page, number: number) =>
    expect.poll(() => entry(page, number).first().evaluate((e) => getComputedStyle(e).opacity))

  test('fades the others in every view', async ({ page }) => {
    const { requests } = await open(page, '/month/2026-12-23')
    await expect(name(page, 'Events')).toHaveAttribute('aria-pressed', 'false')
    await name(page, 'Events').click()
    await expect(name(page, 'Events')).toHaveAttribute('aria-pressed', 'true')
    await opacity(page, 6).toBe('1')
    await opacity(page, 9).toBe('0.3')
    // A line with a time gets a background, like the capsule of a whole day.
    const background = (number: number) =>
      entry(page, number).first().evaluate((e) => getComputedStyle(e).backgroundColor)
    expect(await background(6)).not.toBe('rgba(0, 0, 0, 0)')
    expect(await background(2)).toBe('rgba(0, 0, 0, 0)')
    // Nothing was hidden or saved.
    await expect(page.getByRole('checkbox', { name: 'Exams' })).toBeChecked()
    expect(requests.some((request) => /^(PATCH|POST).*categories/.test(request))).toBe(false)

    await name(page, 'Exams').click()
    await expect(name(page, 'Events')).toHaveAttribute('aria-pressed', 'false')
    await opacity(page, 9).toBe('1')
    await opacity(page, 6).toBe('0.3')
    await page.goto('/week/2026-12-29')
    // It is not kept anywhere.
    await expect(name(page, 'Exams')).toHaveAttribute('aria-pressed', 'false')
    await name(page, 'Exams').click()
    await opacity(page, 10).toBe('0.3')
    await page.keyboard.press('d')
    await expect(page).toHaveURL('/day/2026-12-29')
    await expect(name(page, 'Exams')).toHaveAttribute('aria-pressed', 'true')
    await opacity(page, 10).toBe('0.3')
    await opacity(page, 9).toBe('1')
    await name(page, 'Exams').click()
    await opacity(page, 10).toBe('1')
  })

  test('faded items still work, and the open one is not faded', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-23')
    await name(page, 'Events').click()
    await opacity(page, 12).toBe('0.3')
    const circle = page.getByRole('checkbox', { name: 'Completed: Essay' })
    await circle.click()
    await expect(circle).toBeChecked()

    const { width } = await getBox(cell(page, '2026-12-08'))
    const from = await getCenter(entry(page, 2))
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + width, from.y, { steps: 8 })
    await page.mouse.up()
    await expect
      .poll(() => getItem(tables, 2).start_at)
      .toBe(instant('2026-12-09T09:15:00+07:00'))

    await entry(page, 9).click()
    await expect(page).toHaveURL(`/items/${getId(9)}`)
    await opacity(page, 9).toBe('1')
    // The first Escape closes it, the second deselects it, and the third ends the highlight.
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL('/month/2026-12-23')
    await expect(entry(page, 9)).toHaveAttribute('data-selected', 'true')
    await page.keyboard.press('Escape')
    await expect(entry(page, 9)).not.toHaveAttribute('data-selected')
    await expect(name(page, 'Events')).toHaveAttribute('aria-pressed', 'true')
    await opacity(page, 9).toBe('0.3')
    await page.keyboard.press('Escape')
    await expect(name(page, 'Events')).toHaveAttribute('aria-pressed', 'false')
    await opacity(page, 9).toBe('1')
  })

  test('a hidden calendar fades nothing, and the list of a busy day fades too', async ({
    page,
  }) => {
    await open(page, '/month/2026-12-23', (tables) => {
      const base = getItem(tables, 9)
      for (let index = 0; index < 8; index++) {
        tables.items.push({ ...base, id: getId(40 + index), title: `Extra ${index}` })
      }
    })
    await name(page, 'Hidden').click()
    await expect(name(page, 'Hidden')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('checkbox', { name: 'Hidden' })).not.toBeChecked()
    await expect(page.locator('[data-faded]')).toHaveCount(0)
    await page.getByRole('checkbox', { name: 'Hidden' }).click()
    await opacity(page, 6).toBe('0.3')
    await opacity(page, 15).toBe('1')

    await page.getByRole('button', { name: /\d+ more…$/ }).click()
    const list = page.getByRole('dialog')
    await expect(list.locator('[data-entry]')).toHaveCount(12)
    await expect(list.locator('[data-faded]')).toHaveCount(12)
  })

  test('ends when the calendar is archived', async ({ page }) => {
    const { tables } = await open(page, '/month/2026-12-23')
    await name(page, 'Events').click()
    await opacity(page, 9).toBe('0.3')
    const calendar = tables.categories.find(({ name }) => name === 'Events')
    if (!calendar) throw new Error('No calendar')
    calendar.archived_at = '2026-12-23T05:20:00Z'
    // The app loads its data again when it comes back.
    await page.clock.setFixedTime(new Date('2026-12-23T06:20:00Z'))
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })
    await expect(name(page, 'Events')).toHaveCount(0)
    await opacity(page, 9).toBe('1')
  })

  test('works with the keyboard, and Edit can be reached', async ({ page }) => {
    await open(page, '/month/2026-12-23')
    await name(page, 'Events').focus()
    await page.keyboard.press('Space')
    await expect(name(page, 'Events')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Enter')
    await expect(name(page, 'Events')).toHaveAttribute('aria-pressed', 'false')
    const edit = page.getByRole('link', { name: 'Edit Calendars' })
    await expect(edit).toHaveCSS('opacity', '1')
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    })
    await page.mouse.move(900, 500)
    await expect(edit).toHaveCSS('opacity', '0')
    await name(page, 'Events').hover()
    await expect(edit).toHaveCSS('opacity', '1')
  })
})
