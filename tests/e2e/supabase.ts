import type { BrowserContext, Page, Route } from '@playwright/test'
import { SESSION_KEY } from '../../src/lib/supabase.ts'
import {
  createCategoryRow,
  createItemRow,
  createSampleData,
  type CategoryRow,
  type ItemRow,
  type Tables,
} from './sampleData.ts'

type SavePayload = Partial<ItemRow> & {
  id: string
  expected_rev?: number
  expected_updated_at?: string
  reminders?: object[]
}

/** Built into the app under test by playwright.config.ts. Nothing answers at this address. */
export const SUPABASE_URL = 'https://supabase.test'
export const EMAIL = 'someone@example.com'
export const PASSWORD = 'correct horse battery staple'

/** The other columns only change updated_at. */
const REV_COLUMNS = [
  'title',
  'category_id',
  'all_day',
  'start_at',
  'end_at',
  'start_date',
  'end_date',
  'timezone',
  'rrule',
] as const satisfies (keyof ItemRow)[]

/** The database compares moments, not how they are written. */
const isSameValue = (a: unknown, b: unknown) =>
  a === b ||
  [a, b].every((value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value)) &&
    Date.parse(String(a)) === Date.parse(String(b))

const getReminderText = (reminders: object[]) =>
  reminders
    .map((reminder) =>
      ['type', 'minutes_before', 'days_before', 'at_time', 'remind_at']
        .map((column) => String((reminder as Record<string, unknown>)[column]))
        .join(' '),
    )
    .sort()
    .join()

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

/**
 * Answers for Supabase and returns the list of requests, such as "POST /auth/v1/logout". The tables
 * live in the given object, so a test can read and change them.
 */
export async function mockSupabase(
  page: Page,
  tables: Tables = createSampleData(),
): Promise<string[]> {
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

  /** With the status that PostgREST gives, such as 409 for PT409. */
  const fail = (route: Route, code: string) =>
    reply(route, code.startsWith('PT') ? Number(code.slice(2)) : 409, { code, message: 'no' })
  let changes = 0
  const getNextTime = () => new Date(Date.UTC(2026, 11, 23, 5, 0, ++changes)).toISOString()
  const getNextId = () => `90000000-0000-4000-8000-${String(++changes).padStart(12, '0')}`

  /** As the triggers do. Every change of the states of an item raises its rev too. */
  const touch = (item: ItemRow, raisesRev = true) =>
    Object.assign(item, { rev: item.rev + (raisesRev ? 1 : 0), updated_at: getNextTime() })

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
    if (pathname === '/rest/v1/rpc/bootstrap_user') {
      Object.assign(tables, {
        ...createSampleData(),
        items: [],
        occurrence_states: [],
      })
      return reply(route, 204)
    }
    if (pathname === '/rest/v1/rpc/set_occurrence_completed') {
      const { p_item_id, p_key, p_completed } = request.postDataJSON() as {
        p_item_id: string
        p_key: string
        p_completed: boolean
      }
      const item = tables.items.find(({ id }) => id === p_item_id)
      if (item?.deleted_at !== null) return fail(route, 'PT404')
      const others = tables.occurrence_states.filter(
        (state) => state.item_id !== p_item_id || state.occurrence_key !== p_key,
      )
      const wasCompleted = others.length < tables.occurrence_states.length
      if (wasCompleted !== p_completed) {
        tables.occurrence_states = p_completed
          ? [
              ...others,
              {
                item_id: p_item_id,
                occurrence_key: p_key,
                completed_at: '2026-12-23T05:00:00+00:00',
              },
            ]
          : others
        touch(item)
      }
      return reply(route, 200, [item])
    }
    if (pathname === '/rest/v1/rpc/save_item') {
      const { payload } = request.postDataJSON() as { payload: SavePayload }
      const { id, expected_rev, expected_updated_at, reminders, ...fields } = payload
      const stored = tables.items.find((item) => item.id === id)
      if (expected_rev === undefined && stored) return fail(route, '23505')
      if (expected_rev !== undefined) {
        if (stored?.deleted_at !== null) return fail(route, 'PT404')
        if (stored.rev !== expected_rev || stored.updated_at !== expected_updated_at) {
          return fail(route, 'PT409')
        }
      }
      const category = tables.categories.find((other) => other.id === fields.category_id)
      if (!category) return fail(route, 'PT404')
      const before = tables.reminders.filter(({ item_id }) => item_id === id)
      const item: ItemRow = { ...(stored ?? createItemRow(id)), ...fields, kind: category.kind }
      if (stored) {
        const raisesRev =
          REV_COLUMNS.some((column) => !isSameValue(item[column], stored[column])) ||
          (reminders !== undefined && getReminderText(reminders) !== getReminderText(before))
        touch(item, raisesRev)
      }
      tables.items = [...tables.items.filter((other) => other !== stored), item]
      if (reminders) {
        tables.reminders = [
          ...tables.reminders.filter(({ item_id }) => item_id !== id),
          ...reminders.map((reminder) => ({ ...reminder, id: getNextId(), item_id: id })),
        ]
      }
      return reply(route, 200, [item])
    }
    if (pathname === '/rest/v1/rpc/set_item_deleted') {
      const { p_item_id, p_deleted, p_expected_rev } = request.postDataJSON() as {
        p_item_id: string
        p_deleted: boolean
        p_expected_rev: number
      }
      const item = tables.items.find(({ id }) => id === p_item_id)
      if (!item) return fail(route, 'PT404')
      if (item.rev !== p_expected_rev) return fail(route, 'PT409')
      if ((item.deleted_at !== null) !== p_deleted) touch(item)
      item.deleted_at = p_deleted ? '2026-12-23T05:00:00+00:00' : null
      return reply(route, 200, [item])
    }
    const table = pathname.replace('/rest/v1/', '')
    if (table === 'user_settings' && request.method() === 'PATCH') {
      tables.user_settings = tables.user_settings.map((row) => ({
        ...row,
        ...(request.postDataJSON() as object),
      }))
      return reply(route, 204)
    }
    if (table === 'categories' && request.method() !== 'GET') {
      // Such as "eq.1" or "in.(1,2)"
      const filter = new URL(request.url()).searchParams.get('id') ?? ''
      const isMeant = ({ id }: { id: string }) => filter.includes(id)
      if (request.method() === 'POST') {
        const row = request.postDataJSON() as Partial<CategoryRow>
        const created = { ...createCategoryRow(getNextId()), ...row }
        tables.categories.push(created)
        return reply(route, 201, [created])
      }
      // Also items in the trash, as in the database.
      const hasItems = tables.items.some((item) => filter.includes(item.category_id))
      if (request.method() === 'DELETE') {
        if (hasItems) return fail(route, '23503')
        tables.categories = tables.categories.filter((row) => !isMeant(row))
        return reply(route, 204)
      }
      const change = request.postDataJSON() as Partial<CategoryRow>
      if (change.kind && hasItems) return fail(route, '23503')
      tables.categories = tables.categories.map((row) =>
        isMeant(row) ? { ...row, ...change } : row,
      )
      return reply(route, 204)
    }
    if (request.method() === 'GET' && table in tables) {
      const { searchParams } = new URL(request.url())
      // Without a content range, the app reads on until a page is empty.
      if (searchParams.has('or')) return reply(route, 200, [])
      const rows = (tables[table as keyof Tables] as Record<string, unknown>[])
        .filter((row) => !searchParams.has('deleted_at') || row.deleted_at === null)
        .filter((row) =>
          ['id', 'item_id'].every((column) =>
            searchParams.getAll(column).every((filter) => {
              const [operator, value = ''] = filter.split('.')
              return operator === 'eq' ? row[column] === value : String(row[column]) > value
            }),
          ),
        )
      return reply(
        route,
        200,
        rows.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1)),
      )
    }
    return reply(route, 404, {})
  })
  return requests
}

export async function logIn(page: Page, password = PASSWORD) {
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Log In' }).click()
}
