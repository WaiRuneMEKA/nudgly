import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { holdTimers } from './heldTimers.ts'
import { mockSupabase, startSignedIn } from './supabase.ts'

// A page follows its scrolling with the address, 150 ms after nothing moves any more.
const SETTLE_MS = 150

test.use({
  viewport: { width: 402, height: 874 },
  hasTouch: true,
  serviceWorkers: 'block',
})

async function open(
  page: Page,
  context: BrowserContext,
  path: string,
  view: Record<string, string> = {},
) {
  await startSignedIn(context)
  await page.clock.setFixedTime(new Date('2026-12-23T05:20:00Z'))
  await page.addInitScript((view) => {
    for (const [name, value] of Object.entries(view)) localStorage.setItem(name, value)
  }, view)
  await holdTimers(page, SETTLE_MS)
  await mockSupabase(page)
  await page.goto(path)
  await expect(title(page)).toBeAttached()
  // The agenda gets its days from the items, which come later.
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => window.fireHeldTimers())
}

const title = (page: Page) =>
  page.locator('[data-layer] h1:not([data-ghost], [data-ghost] *)').first()

interface Move {
  scroller: string
  left?: number
  top?: number
  /** A selector. Taps the first match that is on the screen. */
  tap: string
  /** Whether the page reports where it has scrolled to before or after the tap */
  settles: 'before' | 'after'
}

/**
 * Scrolls, taps something and lets the page settle, all before React can show the next page.
 * Returns the address right after the tap.
 */
const scrollAndTap = (page: Page, move: Move) =>
  page.evaluate(async ({ scroller, left = 0, top = 0, tap, settles }) => {
    const find = (selector: string) =>
      [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => {
        const box = element.getBoundingClientRect()
        const isOnScreen =
          box.top >= 0 &&
          box.bottom <= innerHeight &&
          box.left >= -10 &&
          box.right <= innerWidth + 1
        return isOnScreen && !element.closest('[data-ghost]')
      })
    find(scroller)[0]?.scrollBy({ left, top, behavior: 'instant' })
    for (let count = 0; count < 4; count++) await new Promise(requestAnimationFrame)
    const target = find(tap)[0]
    let settled = 0
    if (settles === 'before') settled = window.fireHeldTimers()
    target?.click()
    const address = location.pathname
    if (settles === 'after') settled = window.fireHeldTimers()
    return { address, settled }
  }, move)

const MONTH = '[data-scroller]'
const COMPACT = { 'nudgly-month-view': 'compact' }
const LIST = { 'nudgly-month-view': 'list' }
const SINGLE = { 'nudgly-day-view': 'single' }
const AGENDA = { 'nudgly-day-view': 'list' }

const CASES: {
  name: string
  from: string
  view?: Record<string, string>
  move: Omit<Move, 'settles'>
  address: RegExp
  heading: string | RegExp
}[] = [
  {
    name: 'a month, then a day',
    from: '/month/2026-12-23',
    view: COMPACT,
    move: { scroller: MONTH, top: -400, tap: 'a[href^="/day/"]' },
    address: /^\/day\/2026-1[01]-/,
    heading: /— (Oct|Nov) \d+, 2026$/,
  },
  {
    name: 'a month in the list, then its year',
    from: '/month/2026-12-23',
    view: LIST,
    move: { scroller: MONTH, left: 402, tap: 'a[href^="/year/"]' },
    address: /^\/year\/202[67]$/,
    heading: /^Year 202[67]$/,
  },
  {
    name: 'a year, then a month',
    from: '/year/2026',
    move: { scroller: MONTH, top: -690, tap: 'a[href="/month/2025-03-01"]' },
    address: /^\/month\/2025-03-01$/,
    heading: 'March',
  },
  {
    name: 'a day, then its month',
    from: '/day/2026-12-31',
    view: SINGLE,
    move: { scroller: 'main[aria-label=Timeline]', left: 349, tap: 'a[href^="/month/"]' },
    address: /^\/month\/2026-12-31$/,
    heading: 'December',
  },
  {
    name: 'a week, then the month',
    from: '/day/2026-12-31',
    view: SINGLE,
    move: { scroller: '[aria-label=Week]', left: 402, tap: 'a[href^="/month/"]' },
    address: /^\/month\/2026-12-31$/,
    heading: 'December',
  },
  {
    name: 'the agenda, then a month',
    from: '/day/2026-12-23',
    view: AGENDA,
    move: { scroller: MONTH, top: 300, tap: 'a[href^="/month/"]' },
    address: /^\/month\/2026-12-/,
    heading: 'December',
  },
]

test.describe('what is tapped right after scrolling opens', () => {
  for (const { name, from, view, move, address, heading } of CASES) {
    test(name, async ({ page, context }) => {
      await open(page, context, from, view)
      const tapped = await scrollAndTap(page, { ...move, settles: 'after' })
      expect(tapped.settled).toBeGreaterThan(0)
      expect(tapped.address).toMatch(address)
      await expect(title(page)).toHaveText(heading)
      await expect(page).toHaveURL(tapped.address)
      // Nothing of the page before comes later.
      await page.evaluate(() => window.fireHeldTimers())
      await expect(title(page)).toHaveText(heading)
      await expect(page).toHaveURL(tapped.address)
    })
  }

  for (const { name, from, view, move } of [
    {
      name: 'a month',
      from: '/month/2026-12-23',
      view: COMPACT,
      move: { scroller: MONTH, top: -400 },
    },
    {
      name: 'a day',
      from: '/day/2026-12-31',
      view: SINGLE,
      move: { scroller: 'main[aria-label=Timeline]', left: 349 },
    },
  ]) {
    test(`${name}, then Add, and the address follows when that closes`, async ({
      page,
      context,
    }) => {
      await open(page, context, from, view)
      const tapped = await scrollAndTap(page, { ...move, tap: 'a[href^="/new"]', settles: 'after' })
      expect(tapped).toEqual({ address: '/new', settled: 1 })
      const form = page.getByRole('dialog', { name: 'New Event' })
      await expect(form).toBeVisible()
      await page.evaluate(() => window.fireHeldTimers())
      await expect(page).toHaveURL(/\/new/)
      await expect(form).toBeVisible()

      await form.getByRole('button', { name: 'Cancel' }).click()
      await expect(form).toHaveCount(0)
      await expect(page).toHaveURL(from)
      await expect(page.locator('[data-layer]')).toHaveCount(1)
      await page.evaluate(() => window.fireHeldTimers())
      await expect(page).toHaveURL(/\/(month\/2026-1[01]-\d\d|day\/2027-01-01)$/)
    })
  }

  for (const { name, from, view, move, address, heading } of [
    {
      name: 'a month',
      from: '/month/2026-12-23',
      view: COMPACT,
      move: { scroller: MONTH, top: -900 },
      address: '/',
      heading: 'December',
    },
    {
      name: 'a day',
      from: '/day/2026-12-23',
      view: SINGLE,
      move: { scroller: 'main[aria-label=Timeline]', left: 698 },
      address: '/day/2026-12-23',
      heading: /Dec 23, 2026$/,
    },
  ]) {
    test(`${name}, which the address already follows, then Today`, async ({ page, context }) => {
      await open(page, context, from, view)
      await page.evaluate(() => {
        for (const button of document.querySelectorAll('button')) {
          if (button.textContent === 'Today') button.dataset.today = ''
        }
      })
      const scroller = page.locator(`${move.scroller}:not([data-ghost])`)
      const getPlace = () => scroller.evaluate((e) => [e.scrollLeft, e.scrollTop])
      const start = await getPlace()
      const tapped = await scrollAndTap(page, { ...move, tap: '[data-today]', settles: 'before' })
      expect(tapped).toEqual({ address, settled: 1 })
      await expect.poll(getPlace).toEqual(start)
      await page.evaluate(() => window.fireHeldTimers())
      await expect(title(page)).toHaveText(heading)
      await expect(page).toHaveURL(address)
      // Scrolling still leads the address afterwards.
      await scrollAndTap(page, { ...move, tap: 'nothing', settles: 'before' })
      await expect(page).not.toHaveURL(address)
    })
  }
})
