import { expect, test, type Page } from '@playwright/test'
import { createSampleData } from './sampleData.ts'
import { mockSupabase, startSignedIn, SUPABASE_URL } from './supabase.ts'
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
  await page.clock.setFixedTime(new Date('2026-12-23T05:00:00Z'))
})

async function open(page: Page, path = '/') {
  const tables = createSampleData()
  await mockSupabase(page, tables)
  await page.goto(path)
  return tables
}

const sheet = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })

test('calendars can be hidden and shown', async ({ page }) => {
  const tables = await open(page)
  await page.getByRole('link', { name: 'Calendars' }).click()
  const list = sheet(page, 'Calendars')
  const events = list.getByRole('checkbox', { name: 'Events' })
  await events.click()
  await expect(events).not.toBeChecked()
  await expect
    .poll(() => tables.categories.find(({ name }) => name === 'Events')?.is_visible)
    .toBe(false)
  await list.getByRole('button', { name: 'Done' }).click()
  await expect(list).toHaveCount(0)
  await expect(page.getByText('Essay')).toBeVisible()
  await expect(page.getByText('Band practice')).toHaveCount(0)

  await page.getByRole('link', { name: 'Calendars' }).click()
  await list.getByRole('button', { name: 'Hide All' }).click()
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await list.getByRole('button', { name: 'Show All' }).click()
  await expect(list.getByRole('checkbox', { checked: false })).toHaveCount(0)
})

test('a calendar that cannot be hidden comes back', async ({ page }) => {
  await open(page, '/calendars')
  await page.route(`${SUPABASE_URL}/rest/v1/categories*`, (route) =>
    route.request().method() === 'PATCH' ? route.abort() : route.fallback(),
  )
  const events = page.getByRole('checkbox', { name: 'Events' })
  await events.click()
  await expect(sheet(page, 'Calendars').getByText('The change could not be saved.')).toBeVisible()
  await expect(events).toBeChecked()
})

test('a new calendar', async ({ page }) => {
  const tables = await open(page)
  await page.getByRole('link', { name: 'Calendars' }).click()
  await page.getByRole('link', { name: 'Add Calendar' }).click()
  const editor = sheet(page, 'Add Calendar')
  await expect(editor.getByRole('button', { name: 'Done' })).toBeDisabled()
  await editor.getByLabel('Name').fill('Chess')
  await editor.getByRole('button', { name: 'Green' }).click()
  await editor.getByRole('combobox', { name: 'Type' }).selectOption('task')
  await editor.getByRole('combobox', { name: 'Default Alert' }).selectOption('30')
  await editor.getByRole('button', { name: 'Done' }).click()

  const list = sheet(page, 'Calendars')
  await expect(list.getByRole('checkbox', { name: 'Chess' })).toBeChecked()
  expect(tables.categories.at(-1)).toMatchObject({
    name: 'Chess',
    color: '#34C759',
    kind: 'task',
    default_minutes_before: [30],
    sort_order: 8,
  })
  await list.getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL('/')
})

test('a calendar can be renamed, and changes are not lost without a question', async ({ page }) => {
  const tables = await open(page, '/calendars')
  await page.getByRole('link', { name: 'Edit Events' }).click()
  const editor = sheet(page, 'Edit Calendar')
  // It has items.
  await expect(editor.getByRole('combobox', { name: 'Type' })).toBeDisabled()
  await editor.getByLabel('Name').fill('Clubs')
  await page.goBack()
  await page.getByRole('button', { name: 'Keep Editing' }).click()
  await editor.getByRole('button', { name: 'Done' }).click()
  await expect(sheet(page, 'Calendars').getByRole('checkbox', { name: 'Clubs' })).toBeVisible()
  expect(tables.categories[4]).toMatchObject({ name: 'Clubs', color: '#FF9500' })
})

test('a calendar with items is archived instead of deleted, and can be restored', async ({
  page,
}) => {
  await open(page, '/calendars')
  await page.getByRole('link', { name: 'Edit Events' }).click()
  await page.getByRole('button', { name: 'Delete Calendar' }).click()
  await expect(page.getByText(/still has 4 items, so it cannot be deleted/)).toBeVisible()
  await page.getByRole('button', { name: 'Archive Calendar' }).click()
  const archived = page.getByRole('region', { name: 'Archived' })
  await expect(archived.getByRole('checkbox', { name: 'Events' })).toBeVisible()

  await page.goto('/new')
  const options = page.getByRole('combobox', { name: 'Calendar' }).getByRole('option')
  await expect(options).toHaveText(['Exams', 'Navy', 'Paper', 'Hidden', 'Homework', 'Project'])

  await page.goto('/calendars')
  await page.getByRole('link', { name: 'Edit Events' }).click()
  await page.getByRole('button', { name: 'Restore Calendar' }).click()
  await expect(
    page.getByRole('region', { name: 'Calendars' }).getByRole('checkbox', { name: 'Events' }),
  ).toBeVisible()
})

test('deleted items also keep a calendar', async ({ page }) => {
  const tables = createSampleData()
  for (const item of tables.items) {
    if (item.title === 'Rowing') item.deleted_at = '2026-12-22T00:00:00+00:00'
  }
  await mockSupabase(page, tables)
  await page.goto('/calendars')
  await page.getByRole('link', { name: 'Edit Navy' }).click()
  await page.getByRole('button', { name: 'Delete Calendar' }).click()
  await page
    .getByRole('dialog', { name: /^Are you sure/ })
    .getByRole('button', { name: 'Delete Calendar' })
    .click()
  await expect(page.getByText(/still has deleted items/)).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).last().click()

  // Without them it can be deleted.
  tables.items = tables.items.filter(({ title }) => title !== 'Rowing')
  await page.getByRole('button', { name: 'Delete Calendar' }).click()
  await page
    .getByRole('dialog', { name: /^Are you sure/ })
    .getByRole('button', { name: 'Delete Calendar' })
    .click()
  await expect(page.getByRole('checkbox', { name: 'Events' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Navy' })).toHaveCount(0)
})

test('the alert time of all-day items', async ({ page }) => {
  const tables = await open(page, '/calendars')
  await page.getByRole('link', { name: 'Settings' }).click()
  const settings = sheet(page, 'Settings')
  await expect(settings.getByText(/keep their time/)).toBeVisible()
  await chooseTime(settings, 'All-Day Alert Time', '07:30')
  // Closing the page at once does not lose it.
  await settings.getByRole('button', { name: 'Calendars' }).click()
  await expect
    .poll(() => (tables.user_settings[0] as { all_day_alert_time: string }).all_day_alert_time)
    .toMatch(/^07:30/)
  await page.goto('/new')
  await page.getByRole('switch', { name: 'All-day' }).click()
  await expect(
    page.getByRole('combobox', { name: 'Alert', exact: true }).locator('option:checked'),
  ).toHaveText('On the day (7:30)')
})
