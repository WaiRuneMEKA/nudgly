import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Session } from '../features/auth/session'
import { createAppClient } from '../lib/supabase'
import { setCategoriesVisibleMutation, useCategories } from './categories'
import { setCompletedMutation, useItems } from './items'
import { queryKeys } from './keys'
import { createQueryClient } from './queryClient'

const SESSION: Session = {
  isSignedIn: () => true,
  subscribe: () => () => undefined,
  logIn: () => Promise.resolve(null),
  end: () => Promise.resolve(),
}
const client = createAppClient({
  supabaseUrl: 'https://supabase.test',
  supabaseKey: 'sb_publishable_test',
  vapidPublicKey: '',
})

interface Write {
  succeed: () => void
  fail: () => void
}

let states: Map<string, Set<string>>
let revs: Map<string, number>
let visible: Map<string, boolean>
/** Changes wait here until the test answers them. */
let writes: Write[]
let itemLoads: number
/** While set, reading the items waits, with the data from when it started. */
let readGate: Promise<void> | null

const refuse = () => Response.json({ code: '42501', message: 'no' }, { status: 403 })

beforeEach(() => {
  states = new Map([
    ['i1', new Set<string>()],
    ['i2', new Set<string>()],
  ])
  revs = new Map([
    ['i1', 1],
    ['i2', 1],
  ])
  visible = new Map([
    ['c1', true],
    ['c2', true],
    ['c3', false],
  ])
  writes = []
  itemLoads = 0
  readGate = null
  const getItem = (id: string) => ({
    id,
    rev: revs.get(id),
    updated_at: '2026-12-23T00:00:00Z',
    deleted_at: null,
  })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const { pathname, searchParams } = new URL(request.url)
    const path = pathname.replace('/rest/v1/', '')
    if (request.method !== 'GET') {
      const body = JSON.parse(await request.text()) as Record<string, unknown>
      return new Promise<Response>((resolve) => {
        writes.push({
          fail: () => {
            resolve(refuse())
          },
          succeed() {
            if (path === 'categories') {
              for (const id of visible.keys()) {
                if (searchParams.get('id')?.includes(id)) visible.set(id, body.is_visible === true)
              }
              resolve(new Response(null, { status: 204 }))
              return
            }
            const id = String(body.p_item_id)
            if (body.p_completed === true) states.get(id)?.add(String(body.p_key))
            else states.get(id)?.delete(String(body.p_key))
            revs.set(id, (revs.get(id) ?? 0) + 1)
            resolve(Response.json([getItem(id)]))
          },
        })
      })
    }
    const isNextPage = searchParams.has('id') || searchParams.has('or')
    let rows: object[] = []
    if (path === 'items') rows = [...states.keys()].map(getItem)
    if (path === 'categories') {
      rows = [...visible].map(([id, is_visible]) => ({ id, is_visible, sort_order: 0 }))
    }
    if (path === 'occurrence_states') {
      rows = [...states].flatMap(([item_id, keys]) =>
        [...keys].map((occurrence_key) => ({ item_id, occurrence_key, completed_at: 'x' })),
      )
    }
    if (path === 'items' && !isNextPage) itemLoads += 1
    if (readGate) await readGate
    return Response.json(isNextPage ? [] : rows)
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function start() {
  const queryClient = createQueryClient(SESSION)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  const useAll = () => ({
    items: useItems(client).items,
    categories: useCategories(client).categories,
    complete: useMutation(setCompletedMutation(client)).mutate,
    show: useMutation(setCategoriesVisibleMutation(client)).mutate,
  })
  const { result } = renderHook(useAll, { wrapper })
  await waitFor(() => {
    expect(result.current.items).toBeDefined()
    expect(result.current.categories).toBeDefined()
  })
  return {
    result,
    queryClient,
    openAnother: () => renderHook(useAll, { wrapper }),
    tap(itemId: string, key: string, completed: boolean) {
      act(() => {
        result.current.complete({ itemId, key, completed })
      })
    },
    show(ids: string[], isVisible: boolean) {
      act(() => {
        result.current.show({ ids, isVisible })
      })
    },
    getKeys: (id: string) =>
      result.current.items
        ?.find((item) => item.id === id)
        ?.states.map(({ occurrence_key }) => occurrence_key),
    getVisible: () =>
      result.current.categories?.filter(({ is_visible }) => is_visible).map(({ id }) => id),
  }
}

/** Answers the change with this number, once it was sent. */
async function answer(index: number, how: keyof Write) {
  await waitFor(() => {
    expect(writes.length).toBeGreaterThan(index)
  })
  await act(async () => {
    writes[index]?.[how]()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

/** Reads hang from now on, so that only the answers of the changes count. */
const holdReads = () => {
  let release: () => void = () => undefined
  readGate = new Promise((resolve) => {
    release = resolve
  })
  return () => {
    readGate = null
    release()
  }
}

test('when both a tick and its undoing fail, the task is as the server has it', async () => {
  const app = await start()
  holdReads()
  app.tap('i1', 'single', true)
  app.tap('i1', 'single', false)
  await answer(0, 'fail')
  await answer(1, 'fail')
  expect(app.getKeys('i1')).toEqual([])
})

test('a failure takes back only its own tap, also between others', async () => {
  const app = await start()
  holdReads()
  app.tap('i1', '2026-12-22', true)
  app.tap('i1', '2026-12-23', true)
  app.tap('i2', 'single', true)
  app.tap('i1', '2026-12-22', false)
  await waitFor(() => {
    expect(app.getKeys('i1')).toEqual(['2026-12-23'])
    expect(app.getKeys('i2')).toEqual(['single'])
  })
  await answer(0, 'succeed')
  await answer(1, 'fail')
  expect(app.getKeys('i1')).toEqual([])
  await answer(2, 'succeed')
  await answer(3, 'fail')
  expect(app.getKeys('i1')).toEqual(['2026-12-22'])
  expect(app.getKeys('i2')).toEqual(['single'])
})

test('hiding calendars goes back to what the server has', async () => {
  const app = await start()
  app.show(['c1'], false)
  app.show(['c1', 'c2', 'c3'], true)
  app.show(['c1', 'c2', 'c3'], false)
  await waitFor(() => {
    expect(app.getVisible()).toEqual([])
  })
  holdReads()
  await answer(0, 'succeed')
  await answer(1, 'fail')
  await answer(2, 'fail')
  expect(app.getVisible()).toEqual(['c2'])
})

test('an answer from before a completion does not overtake it', async () => {
  const app = await start()
  const release = holdReads()
  act(() => {
    void app.queryClient.invalidateQueries({ queryKey: queryKeys.items })
  })
  app.tap('i1', 'single', true)
  app.tap('i2', 'single', true)
  await answer(0, 'succeed')
  await act(async () => {
    release()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  expect(app.getKeys('i1')).toEqual(['single'])
  // The new rev can include more than the completion, so it waits for the reload.
  expect(app.result.current.items?.find(({ id }) => id === 'i1')?.rev).toBe(1)
  await answer(1, 'succeed')
})

test('several taps load the items once', async () => {
  const app = await start()
  expect(itemLoads).toBe(1)
  app.tap('i1', '2026-12-22', true)
  app.tap('i1', '2026-12-23', true)
  app.tap('i2', 'single', true)
  await answer(0, 'succeed')
  await answer(1, 'succeed')
  expect(itemLoads).toBe(1)
  await answer(2, 'succeed')
  await waitFor(() => {
    expect(itemLoads).toBe(2)
  })
})

test('another page does not load everything again, but returning to the app does', async () => {
  const app = await start()
  // The items are old at once, as after any change.
  await act(() => app.queryClient.invalidateQueries({ refetchType: 'none' }))
  app.openAnother()
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  expect(itemLoads).toBe(1)
  act(() => {
    window.dispatchEvent(new Event('visibilitychange'))
  })
  await waitFor(() => {
    expect(itemLoads).toBe(2)
  })
})

test('an answer from before a calendar was hidden does not overtake it', async () => {
  const app = await start()
  const release = holdReads()
  act(() => {
    void app.queryClient.invalidateQueries({ queryKey: queryKeys.categories })
  })
  app.show(['c1'], false)
  app.show(['c2'], false)
  await answer(0, 'succeed')
  await act(async () => {
    release()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  expect(app.getVisible()).toEqual([])
  await answer(1, 'fail')
  expect(app.getVisible()).toEqual(['c2'])
})
