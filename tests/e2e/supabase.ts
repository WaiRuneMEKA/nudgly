import type { BrowserContext, Page, Route } from '@playwright/test'
import { SESSION_KEY } from '../../src/lib/supabase.ts'
import {
  createCategoryRow,
  createSampleData,
  type CategoryRow,
  type DeviceRow,
  type ItemRow,
  type Tables,
} from './sampleData.ts'
import {
  checkItem,
  checkOccurrence,
  deleteOccurrence,
  editOccurrence,
  restoreOccurrence,
  saveItem,
  saveReminders,
  type SavePayload,
} from './series.ts'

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
  const fail = (route: Route, code: string) => {
    const status = code.startsWith('PT') ? Number(code.slice(2)) : ['22023', '23514'].includes(code) ? 400 : 409
    return reply(route, status, { code, message: 'no' })
  }
  let changes = 0
  const getNextTime = () => new Date(Date.UTC(2026, 11, 23, 5, 0, ++changes)).toISOString()
  const getNextId = () => `90000000-0000-4000-8000-${String(++changes).padStart(12, '0')}`

  /** As the triggers do. Every change of the states of an item raises its rev too. */
  const touch = (item: ItemRow, raisesRev = true) => {
    const updated_at = getNextTime()
    Object.assign(item, { updated_at }, raisesRev && { rev: item.rev + 1, rev_changed_at: updated_at })
  }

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
    if (pathname === '/rest/v1/push_subscriptions') {
      if (request.method() === 'POST') {
        const row = request.postDataJSON() as Pick<DeviceRow, 'endpoint'>
        const others = (tables.push_subscriptions ?? []).filter(
          ({ endpoint }) => endpoint !== row.endpoint,
        )
        const created = { created_at: getNextTime(), last_success_at: null, ...row, id: getNextId() }
        tables.push_subscriptions = [...others, created as DeviceRow]
        return reply(route, 201)
      }
      if (request.method() !== 'DELETE') return reply(route, 200, tables.push_subscriptions ?? [])
      const filter = new URL(request.url()).searchParams.get('id')
      tables.push_subscriptions = tables.push_subscriptions?.filter(
        ({ id }) => filter !== `eq.${id}`,
      )
      return reply(route, 204)
    }
    if (pathname === '/rest/v1/rpc/bootstrap_user') {
      Object.assign(tables, {
        ...createSampleData(),
        items: [],
        occurrence_states: [],
        push_subscriptions: [],
      })
      return reply(route, 204)
    }
    if (pathname === '/rest/v1/rpc/set_occurrence_completed') {
      const body = request.postDataJSON() as {
        p_item_id: string
        p_key: string
        p_completed: boolean
        p_completed_at?: string
      }
      const { p_item_id, p_key, p_completed } = body
      const item = tables.items.find(({ id }) => id === p_item_id)
      if (item?.deleted_at !== null) return fail(route, 'PT404')
      const problem = checkOccurrence(tables, item, p_key)
      if (problem !== null) return fail(route, problem)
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
                completed_at: body.p_completed_at ?? '2026-12-23T05:00:00+00:00',
                is_cancelled: false,
              },
            ]
          : others
        touch(item)
      }
      return reply(route, 200, [item])
    }
    if (pathname === '/rest/v1/rpc/save_item') {
      const { payload } = request.postDataJSON() as { payload: SavePayload }
      const saved = saveItem(tables, payload, touch, getNextId)
      return typeof saved === 'string' ? fail(route, saved) : reply(route, 200, [saved])
    }
    if (/\/rpc\/(edit|delete|restore)_occurrence$/.test(pathname)) {
      const body = request.postDataJSON() as {
        p_item_id: string
        p_key: string
        p_scope: string
        p_expected_rev: number
        p_expected_updated_at?: string
        p_new_id?: string
        payload?: SavePayload
      }
      const { p_item_id, p_key, p_scope, p_expected_updated_at: updatedAt, payload } = body
      const item = tables.items.find(({ id }) => id === p_item_id)
      if (!item) return fail(route, 'PT404')
      if (
        item.rev !== body.p_expected_rev ||
        (updatedAt !== undefined && item.updated_at !== updatedAt)
      ) {
        return fail(route, 'PT409')
      }
      if (item.deleted_at !== null) return fail(route, 'PT404')
      if (item.rrule === null) return fail(route, '22023')
      const problem = checkOccurrence(tables, item, p_key)
      if (pathname.endsWith('/restore_occurrence')) {
        if (problem === '22023') return fail(route, problem)
        restoreOccurrence(tables, item, p_key, touch)
        return reply(route, 200, [item])
      }
      if (problem !== null) return fail(route, problem)
      if (!payload) {
        deleteOccurrence(tables, item, p_key, p_scope, touch)
        return reply(route, 200, [item])
      }
      const { reminders, ...fields } = payload
      const category = tables.categories.find(({ id }) => id === fields.category_id)
      if (!category) return fail(route, 'PT404')
      const isAlone = p_scope === 'this_only'
      if (isAlone && (fields.rrule ?? null) !== null) return fail(route, '22023')
      const newId = body.p_new_id ?? getNextId()
      const newReminders =
        reminders ?? tables.reminders.filter(({ item_id }) => item_id === p_item_id)
      const change = { ...fields, kind: category.kind, ...(isAlone && { rrule: null }) }
      const refused = checkItem({ ...item, ...change }, newReminders)
      if (refused !== null) return fail(route, refused)
      if (tables.items.some(({ id }) => id === newId)) return fail(route, '23505')
      const saved = editOccurrence(tables, item, p_key, p_scope, change, newId, touch)
      saveReminders(tables, saved.id, newReminders, getNextId)
      return reply(route, 200, saved === item ? [item] : [saved, item])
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
          ['id', 'item_id', 'created_at'].every((column) =>
            searchParams.getAll(column).every((filter) => {
              const [, operator, value = ''] = /^(\w+)\.(.*)$/.exec(filter) ?? []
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

/** The next request with this name arrives and is done, but the page never hears about it. */
export const loseAnswer = (page: Page, name: string) =>
  page.evaluate((path) => {
    const send = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const response = await send(input, init)
      const url = input instanceof Request ? input.url : String(input)
      if (!url.endsWith(path)) return response
      window.fetch = send
      throw new TypeError('Load failed')
    }
  }, `/rpc/${name}`)

export async function logIn(page: Page, password = PASSWORD) {
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Log In' }).click()
}
