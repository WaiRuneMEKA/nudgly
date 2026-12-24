import { expect, test } from '@playwright/test'
import { EMAIL, logIn, mockSupabase, SUPABASE_URL } from './supabase.ts'

const PHONE = { width: 390, height: 844 }
const MAC = { width: 1440, height: 900 }

// Requests that pass through a service worker cannot be mocked in every browser.
test.use({ serviceWorkers: 'block', viewport: PHONE })

test('a wrong password shows an error, the right one opens the app', async ({ page }) => {
  await mockSupabase(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Nudgly' })).toBeVisible()
  await expect(page.getByText(/sign up/i)).toHaveCount(0)

  const email = page.getByLabel('Email')
  const password = page.getByLabel('Password')
  await expect(email).toHaveAttribute('autocomplete', 'username')
  await expect(password).toHaveAttribute('autocomplete', 'current-password')
  for (const input of [email, password]) {
    // iOS zooms into inputs with smaller text.
    const size = await input.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))
    expect(size).toBeGreaterThanOrEqual(16)
  }

  await logIn(page, 'wrong')
  await expect(page.getByRole('alert')).toHaveText('The email or password is incorrect.')
  await expect(email).toHaveValue(EMAIL)

  await logIn(page)
  await expect(page.getByRole('link', { name: 'Calendars' })).toBeVisible()
})

test('without a connection the login page says so', async ({ page }) => {
  await page.route(`${SUPABASE_URL}/**`, (route) => route.abort())
  await page.goto('/')
  await logIn(page)
  await expect(page.getByRole('alert')).toContainText('cannot be reached')
})

test('a deep link opens after logging in, and a reload keeps the session', async ({ page }) => {
  await mockSupabase(page)
  await page.goto('/tasks?from=notification')
  await logIn(page)
  await expect(page.getByText('No Tasks')).toBeVisible()
  await expect(page).toHaveURL('/tasks?from=notification')

  await page.reload()
  await expect(page.getByText('No Tasks')).toBeVisible()
})

test('Sign Out returns to the login page for good', async ({ page }) => {
  const requests = await mockSupabase(page)
  await page.goto('/settings')
  await logIn(page)
  await page.getByRole('button', { name: 'Sign Out' }).click()
  await expect(page.getByLabel('Password')).toBeVisible()
  await expect(page).toHaveURL('/')
  await expect.poll(() => requests.at(-1)).toBe('POST /auth/v1/logout')

  await page.reload()
  await expect(page.getByLabel('Password')).toBeVisible()
})

test('Settings on iPhone: Calendars, then Settings', async ({ page }) => {
  await mockSupabase(page)
  await page.goto('/')
  await logIn(page)
  await page.getByRole('link', { name: 'Calendars' }).click()
  await expect(page).toHaveURL('/calendars')
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page).toHaveURL('/settings')
  await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign Out' })).toBeVisible()

  await page.getByRole('button', { name: 'Calendars' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL('/')
})

test('Settings on Mac: with and without the sidebar', async ({ page }) => {
  await mockSupabase(page)
  await page.setViewportSize(MAC)
  await page.goto('/')
  await logIn(page)
  const settings = page.getByRole('link', { name: 'Settings' })
  await expect(settings).toHaveCount(1)
  await settings.click()
  await expect(page).toHaveURL('/settings')
  await expect(page.getByRole('button', { name: 'Calendars' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Done' }).click()

  await page.getByRole('button', { name: 'Sidebar' }).click()
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeHidden()
  await expect(settings).toHaveCount(1)
  await settings.click()
  await expect(page).toHaveURL('/settings')
})

test('a build without settings names them instead of showing a blank page', async ({ page }) => {
  await page.goto('http://localhost:4174/')
  await expect(page.getByRole('heading', { name: 'Nudgly Is Not Set Up' })).toBeVisible()
  for (const name of [
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_PUBLISHABLE_KEY',
    'VITE_VAPID_PUBLIC_KEY',
  ]) {
    await expect(page.getByText(name)).toBeVisible()
  }
})
