import { expect, test, type Page } from '@playwright/test'
import { mockSupabase, startSignedIn } from './supabase.ts'

const PHONE = { width: 390, height: 844 }
const MAC = { width: 1440, height: 900 }

test.beforeEach(async ({ context, page }) => {
  await mockSupabase(page)
  await startSignedIn(context)
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'))
})

function background(page: Page, selector: string) {
  return page.locator(selector).evaluate((element) => getComputedStyle(element).backgroundColor)
}

for (const [colorScheme, phoneBg, macBg] of [
  ['light', 'rgb(255, 255, 255)', 'rgb(255, 255, 255)'],
  ['dark', 'rgb(0, 0, 0)', 'rgb(29, 31, 32)'],
] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme })

    test('phone shell', async ({ page }) => {
      await page.setViewportSize(PHONE)
      await page.goto('/')
      await expect(page.getByRole('heading', { name: 'December', exact: true })).toBeVisible()
      await expect(page.getByRole('link', { name: 'Year 2026' })).toBeVisible()
      for (const name of ['View: List', 'Today']) {
        await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
      }
      for (const name of ['Search', 'Add', 'Calendars']) {
        await expect(page.getByRole('link', { name, exact: true })).toBeVisible()
      }
      expect(await background(page, '[data-layout="phone"]')).toBe(phoneBg)
    })

    test('Mac shell', async ({ page }) => {
      await page.setViewportSize(MAC)
      await page.goto('/')
      await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'CALENDARS' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Month', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      expect(await background(page, '[data-layout="mac"]')).toBe(macBg)
    })
  })
}

const PATHS = [
  '/',
  '/day/2026-12-29',
  '/week/2026-12-29',
  '/year/2026',
  '/tasks',
  '/new',
  '/items/20000000-0000-4000-8000-000000000009',
  '/items/20000000-0000-4000-8000-000000000009/edit',
  '/search',
  '/calendars',
  '/calendars/new',
  '/calendars/10000000-0000-4000-8000-000000000001',
  '/settings',
]

test('the month comes from the device timezone', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T18:00:00Z'))
  await page.setViewportSize(PHONE)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'January' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Year 2027' })).toBeVisible()
})

test('phone touch targets are at least 44 by 44', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  for (const path of PATHS) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    // The form replaces the page that waits for the data.
    await page.waitForLoadState('networkidle')
    for (const target of await page
      // Not the items of the timeline, because their height is their duration.
      .locator('a:not([aria-hidden] *, [aria-label=Timeline] *), button:not([aria-hidden] *)')
      .all()) {
      const box = await target.boundingBox()
      const name = await target.evaluate((e) => e.ariaLabel ?? e.textContent)
      // WebKit gives 43.999998 for 44 in a page that slides in.
      expect(Math.round((box?.width ?? 0) * 100) / 100, `${name} width`).toBeGreaterThanOrEqual(44)
      expect(Math.round((box?.height ?? 0) * 100) / 100, `${name} height`).toBeGreaterThanOrEqual(
        44,
      )
    }
  }
})

test('no horizontal overflow', async ({ page }) => {
  test.setTimeout(180_000)
  for (const width of [320, 375, 402, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    for (const path of [...PATHS, '/nope']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForLoadState('networkidle')
      // Checks every element, because the shells clip or scroll inside the page. Months and days are
      // meant to be swiped sideways: what holds them must fit, and so must the content of each one.
      const overflowing = await page.evaluate(() => {
        const swiped = '.snap-x, .snap-x > *'
        // On a Mac, an event over several days starts in the cell of its first day and reaches over the
        // next ones. The calendar around the cells must still fit, and so must the event itself.
        const day = '[data-layout="mac"] [role="cell"][data-date]'
        const crossed = `${day}, ${day} > :has(> [role="list"]), ${day} [role="list"]`
        const isCutOffText = (e: Element) => {
          const { overflowX, whiteSpace } = getComputedStyle(e)
          return overflowX === 'hidden' && whiteSpace === 'nowrap'
        }
        // A page below a sheet is scaled down.
        const covered = '[inert][aria-hidden], [inert][aria-hidden] *'
        return [...document.querySelectorAll(`body, body *:not(${covered})`)]
          .filter((e) => !e.classList.contains('sr-only') && !(e instanceof SVGElement))
          .filter(
            (e) =>
              (e.scrollWidth > Math.ceil(e.getBoundingClientRect().width) + 1 &&
                !e.matches(swiped) &&
                !e.matches(crossed) &&
                !isCutOffText(e)) ||
              (e.getBoundingClientRect().right > window.innerWidth + 0.5 &&
                !e.parentElement?.closest('.snap-x')),
          )
          .map((e) => e.outerHTML.slice(0, 120))
      })
      expect(overflowing, `${path} at ${width}px`).toEqual([])
    }
  }
})

test('the layout follows the window size and the sidebar can be toggled', async ({ page }) => {
  await page.setViewportSize({ width: 767, height: 900 })
  await page.goto('/')
  await expect(page.locator('[data-layout="phone"]')).toBeVisible()

  await page.setViewportSize({ width: 768, height: 900 })
  await expect(page.locator('[data-layout="mac"]')).toBeVisible()
  const sidebar = page.getByRole('complementary', { name: 'Sidebar' })
  await expect(sidebar).toBeHidden()
  await page.getByRole('button', { name: 'Sidebar' }).click()
  await expect(sidebar).toBeVisible()
  await page.getByRole('button', { name: 'Sidebar' }).click()
  await expect(sidebar).toBeHidden()

  await page.setViewportSize({ width: 1024, height: 900 })
  await expect(sidebar).toBeVisible()
})

test('a short window with a mouse keeps the Mac layout', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/')
  await expect(page.locator('[data-layout="mac"]')).toBeVisible()
})

test.describe('touch devices', () => {
  test.use({ hasTouch: true, isMobile: true })

  test('an iPhone in landscape keeps the phone layout, an iPad gets the Mac layout', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 932, height: 430 })
    await page.goto('/')
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    await expect(page.locator('[data-layout="phone"]')).toBeVisible()

    await page.setViewportSize({ width: 1133, height: 744 })
    await expect(page.locator('[data-layout="mac"]')).toBeVisible()
  })
})

for (const viewport of [PHONE, MAC]) {
  test(`links between calendar and Tasks at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await page.getByRole('link', { name: 'Tasks' }).click()
    await expect(page).toHaveURL('/tasks')
    await expect(page.getByText('Someday')).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible()
    if (viewport === PHONE) {
      await page.getByRole('link', { name: 'Calendar' }).click()
      await expect(page).toHaveURL('/')
    } else {
      await page.getByRole('button', { name: 'Month', exact: true }).click()
      await expect(page).toHaveURL('/month/2026-12-23')
    }
    await expect(page.getByRole('heading', { name: /^December/ })).toBeVisible()
  })
}

test('unknown paths show a not-found page with a link back', async ({ page }) => {
  await page.goto('/nope')
  await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to Calendar' }).click()
  await expect(page).toHaveURL('/')
})
