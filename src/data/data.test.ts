import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { addDays } from '../../shared/localTime'
import type { Session } from '../features/auth/session'
import { createAppClient } from '../lib/supabase'
import { categoriesQuery, updateCategoryMutation } from './categories'
import { ConflictError, DataError, NotFoundError } from './errors'
import { editOccurrenceMutation, itemsQuery, saveItemMutation } from './items'
import { queryKeys } from './keys'
import { createQueryClient } from './queryClient'
import { settingsQuery, updateSettingsMutation } from './settings'

const ITEM_ID = '20000000-0000-4000-8000-00000000000a'

interface SentRequest {
  method: string
  url: URL
  body: unknown
}

let requests: SentRequest[]
/** Answers like the API. A test replaces it. */
let answer: (request: SentRequest) => Response

const client = createAppClient({
  supabaseUrl: 'https://supabase.test',
  supabaseKey: 'sb_publishable_test',
  vapidPublicKey: '',
})
let queryClient: QueryClient

beforeEach(() => {
  requests = []
  answer = () => Response.json([])
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const text = await request.text()
    const sent = {
      method: request.method,
      url: new URL(request.url),
      body: text ? (JSON.parse(text) as unknown) : null,
    }
    requests.push(sent)
    return answer(sent)
  })
})

interface KeyedRow {
  id?: string
  item_id?: string
  occurrence_key?: string
  [column: string]: unknown
}

/** Answers like the API: the rows after the key in the URL, their number, and never more than the limit. */
function answerPage(rows: KeyedRow[], url: URL, limit = 1000) {
  const id = url.searchParams.get('id')?.replace('gt.', '')
  const key =
    /^\(item_id\.gt\.(.+),and\(item_id\.eq\.\1,occurrence_key\.gt\.(.+)\)\)$/.exec(
      url.searchParams.get('or') ?? '',
    )
  const rest = rows.filter((row) => {
    if (id !== undefined) return (row.id ?? '') > id
    const [, itemId, occurrenceKey] = key ?? []
    if (itemId === undefined || occurrenceKey === undefined) return true
    return row.item_id === itemId
      ? (row.occurrence_key ?? '') > occurrenceKey
      : (row.item_id ?? '') > itemId
  })
  const page = rest.slice(0, Math.min(Number(url.searchParams.get('limit') ?? limit), limit))
  const range = page.length > 0 ? `0-${page.length - 1}` : '*'
  return Response.json(page, { headers: { 'content-range': `${range}/${rest.length}` } })
}

const fail = (code: string, status = 400) =>
  Response.json({ code, message: 'Secret title', details: 'Secret title', hint: null }, { status })

describe('reading', () => {
  const createRows = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ id: String(index).padStart(5, '0'), sort_order: 0 }))

  test('continues past the row limit of the API, also when it is lower than a page', async () => {
    const rows = createRows(2300)
    for (const [limit, pages] of [
      [1000, 3],
      [500, 5],
    ] as const) {
      requests = []
      queryClient.clear()
      answer = ({ url }) => answerPage(rows, url, limit)
      await expect(queryClient.query(categoriesQuery(client))).resolves.toEqual(rows)
      expect(requests).toHaveLength(pages)
    }
  })

  test('skips no row when another device deletes one between two pages', async () => {
    let rows = createRows(1500)
    answer = ({ url }) => {
      const response = answerPage(rows, url)
      rows = rows.filter(({ id }) => id !== '00005')
      return response
    }
    const ids = (await queryClient.query(categoriesQuery(client))).map(({ id }) => id)
    expect(ids).toEqual(createRows(1500).map(({ id }) => id))
  })

  test('continues states in the middle of an item', async () => {
    const states = ['a', 'b', 'c'].flatMap((item_id) =>
      Array.from({ length: 700 }, (_, day) => ({
        item_id,
        occurrence_key: addDays('2026-01-01', day),
      })),
    )
    answer = ({ url }) =>
      answerPage(
        url.pathname.endsWith('/items')
          ? [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
          : url.pathname.endsWith('/reminders')
            ? []
            : states,
        url,
      )
    const items = await queryClient.query(itemsQuery(client))
    expect(items.flatMap((item) => item.states)).toEqual(states)
  })

  test('sorts categories by their order', async () => {
    answer = ({ url }) =>
      answerPage([{ id: 'a', sort_order: 2 }, { id: 'b', sort_order: 1 }], url)
    const categories = await queryClient.query(categoriesQuery(client))
    expect(categories.map(({ id }) => id)).toEqual(['b', 'a'])
  })

  test('a change between the parts leaves the item with its old rev', async () => {
    let rev = 1
    let reminders: KeyedRow[] = []
    answer = ({ url }) => {
      const table = url.pathname.split('/').at(-1)
      const response = answerPage(
        table === 'items'
          ? [{ id: 'a', rev }]
          : table === 'reminders'
            ? reminders
            : [],
        url,
      )
      // Another device adds a reminder as soon as the first answer is out.
      rev = 2
      reminders = [{ id: 'r', item_id: 'a' }]
      return response
    }
    // Saving with rev 1 is a conflict. Rev 2 without the reminder would delete it.
    await expect(queryClient.query(itemsQuery(client))).resolves.toEqual([
      { id: 'a', rev: 1, reminders: [{ id: 'r', item_id: 'a' }], states: [] },
    ])
  })

  test('puts reminders and states into their items', async () => {
    const state = { item_id: 'a', occurrence_key: 'single', completed_at: null, is_cancelled: true }
    const reminder = { id: 'r', item_id: 'b', type: 'relative', minutes_before: 5 }
    answer = ({ url }) =>
      answerPage(
        url.pathname.endsWith('/items')
          ? [{ id: 'a' }, { id: 'b' }]
          : url.pathname.endsWith('/reminders')
            ? [reminder]
            : [state],
        url,
      )
    await expect(queryClient.query(itemsQuery(client))).resolves.toEqual([
      { id: 'a', reminders: [], states: [state] },
      { id: 'b', reminders: [reminder], states: [] },
    ])
    const items = requests.find(({ url }) => url.pathname.endsWith('/items'))
    expect(items?.url.searchParams.get('deleted_at')).toBe('is.null')
  })

  test('a failure in one part fails the whole query', async () => {
    answer = ({ url }) => (url.pathname.endsWith('/reminders') ? fail('42501', 403) : answerPage([], url))
    await expect(queryClient.query(itemsQuery(client))).rejects.toBeInstanceOf(DataError)
  })

  test('a new user has no settings yet', async () => {
    await expect(queryClient.query(settingsQuery(client))).resolves.toBeNull()
  })
})

describe('writing', () => {
  const run = <Data, Variables>(
    options: ConstructorParameters<typeof MutationObserver<Data, Error, Variables>>[1],
    variables: Variables,
  ) => new MutationObserver(queryClient, options).mutate(variables)

  const change = {
    id: ITEM_ID,
    expected_rev: 3,
    expected_updated_at: '2026-12-28T00:00:00.123456+00:00',
    title: 'Secret title',
  }

  test('sends the text of the user in the body, never in the URL', async () => {
    await run(saveItemMutation(client), change)
    await run(updateCategoryMutation(client), { id: ITEM_ID, name: 'Secret title' })
    await run(updateSettingsMutation(client), { timezone: 'Europe/Paris' })
    await run(editOccurrenceMutation(client), {
      itemId: ITEM_ID,
      key: '2026-12-28',
      scope: 'this_only',
      expectedRev: 3,
      expectedUpdatedAt: change.expected_updated_at,
      fields: {
        title: 'Secret title',
        all_day: true,
        start_at: null,
        end_at: null,
        start_date: '2026-12-29',
        end_date: '2026-12-29',
      },
    })
    expect(requests.map(({ method, url }) => `${method} ${url.pathname}`)).toEqual([
      'POST /rest/v1/rpc/save_item',
      'PATCH /rest/v1/categories',
      'PATCH /rest/v1/user_settings',
      'POST /rest/v1/rpc/edit_occurrence',
    ])
    expect(requests[0]?.body).toEqual({ payload: change })
    expect(requests[1]?.body).toEqual({ name: 'Secret title' })
    expect(requests[3]?.body).toMatchObject({
      p_item_id: ITEM_ID,
      p_expected_rev: 3,
      p_expected_updated_at: change.expected_updated_at,
    })
    for (const { url } of requests) expect(decodeURIComponent(url.href)).not.toContain('Secret')
  })

  test('a conflict has its own error and marks the items as old', async () => {
    queryClient.setQueryData(queryKeys.items, [])
    answer = () => fail('PT409', 409)
    const error: unknown = await run(saveItemMutation(client), change).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ConflictError)
    expect(error).toHaveProperty('message', 'This item was changed on another device.')
    expect(queryClient.getQueryState(queryKeys.items)?.isInvalidated).toBe(true)
  })

  test('other errors keep the code but not the text of the database', async () => {
    answer = () => fail('PT404', 404)
    await expect(run(saveItemMutation(client), change)).rejects.toBeInstanceOf(NotFoundError)
    answer = () => fail('23514')
    const error: unknown = await run(saveItemMutation(client), change).catch((e: unknown) => e)
    expect(error).toMatchObject({ name: 'DataError', code: '23514' })
    expect(String(error)).not.toContain('Secret')
    answer = () => {
      throw new TypeError('Load failed')
    }
    await expect(run(saveItemMutation(client), change)).rejects.toMatchObject({ code: '' })
  })
})

test('signing out clears the cached data', () => {
  let signedIn = true
  const listeners: (() => void)[] = []
  const session = {
    isSignedIn: () => signedIn,
    subscribe: (listener: () => void) => {
      listeners.push(listener)
      return () => undefined
    },
  } as unknown as Session
  const cache = createQueryClient(session)
  cache.setQueryData(queryKeys.items, ['private'])

  listeners.forEach((listener) => {
    listener()
  })
  expect(cache.getQueryData(queryKeys.items)).toEqual(['private'])
  signedIn = false
  listeners.forEach((listener) => {
    listener()
  })
  expect(cache.getQueryCache().getAll()).toEqual([])
})
