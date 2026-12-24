import type { BrowserContext, Page, Route } from '@playwright/test'
import { SESSION_KEY } from '../../src/lib/supabase.ts'

/** Built into the app under test by playwright.config.ts. Nothing answers at this address. */
export const SUPABASE_URL = 'https://supabase.test'
export const EMAIL = 'someone@example.com'
export const PASSWORD = 'correct horse battery staple'

const HOUR = 3600
const user = { id: '00000000-0000-4000-8000-00000000000a', aud: 'authenticated', email: EMAIL }

function createSession(expiresAt: number) {
  return {
    access_token: 'header.payload.signature',
    refresh_token: 'refresh',
    token_type: 'bearer',
    expires_in: HOUR,
    expires_at: expiresAt,
    user,
  }
}

const FAR_FUTURE = Date.UTC(2100, 0, 1) / 1000

/** Every page of the context starts with a stored session, as if logged in before. */
export async function startSignedIn(
  context: BrowserContext,
  { expiresAt = FAR_FUTURE }: { expiresAt?: number } = {},
) {
  await context.addInitScript(
    ([key, value]) => {
      localStorage.setItem(key, value)
    },
    [SESSION_KEY, JSON.stringify(createSession(expiresAt))] as const,
  )
}

/** Answers for Supabase and returns the list of requests, such as "POST /auth/v1/logout". */
export async function mockSupabase(page: Page): Promise<string[]> {
  const requests: string[] = []

  const reply = (route: Route, status: number, body?: unknown) =>
    route.fulfill({
      status,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
        'access-control-expose-headers': '*',
        'x-supabase-api-version': '2024-01-01',
      },
      ...(body !== undefined && { json: body }),
    })

  await page.route(`${SUPABASE_URL}/**`, async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return reply(route, 204)
    const { pathname } = new URL(request.url())
    requests.push(`${request.method()} ${pathname}`)

    if (pathname === '/auth/v1/token') {
      const { email, password } = request.postDataJSON() as { email: string; password: string }
      return email === EMAIL && password === PASSWORD
        ? reply(route, 200, createSession(FAR_FUTURE))
        : reply(route, 400, { code: 'invalid_credentials', message: 'Invalid login credentials' })
    }
    if (pathname === '/auth/v1/logout') return reply(route, 204)
    if (pathname === '/rest/v1/push_subscriptions') return reply(route, 200, [])
    return reply(route, 404, {})
  })
  return requests
}

export async function logIn(page: Page, password = PASSWORD) {
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Log In' }).click()
}
