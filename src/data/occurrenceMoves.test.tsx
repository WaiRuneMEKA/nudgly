import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { getOccurrencesByDate, getUndatedOccurrence } from '../../shared/recurrence'
import { createNotices, NoticesContext } from '../lib/notices'
import { createAppClient } from '../lib/supabase'
import { useIsMoving, useMovedItems, useMoveOccurrence } from './itemMoves'
import type { ItemWithDetails } from './items'
import { queryKeys } from './keys'
import { editOccurrenceMutation, type OccurrenceTry, type Scope } from './occurrences'
import {
  countReplacements,
  followReplacements,
  forgetReplacements,
  isUnknown,
} from './replacedOccurrences'

const client = createAppClient({
  supabaseUrl: 'https://supabase.test',
  supabaseKey: 'sb_publishable_test',
  vapidPublicKey: '',
})
const KEY = '2026-12-30'
const SERIES = {
  id: 'series',
  category_id: 'c1',
  title: 'Run',
  notes: '',
  location: '',
  url: '',
  course: '',
  priority: 0,
  kind: 'task',
  all_day: true,
  start_at: null,
  end_at: null,
  start_date: '2026-12-28',
  end_date: '2026-12-28',
  timezone: 'Asia/Bangkok',
  rrule: 'FREQ=WEEKLY;BYDAY=MO,WE',
  rev: 4,
  updated_at: '2026-12-23T00:00:00Z',
  deleted_at: null,
  reminders: [],
  states: [{ occurrence_key: KEY, completed_at: '2026-12-23T00:00:00Z', is_cancelled: false }],
} as unknown as ItemWithDetails
const FRIDAY = {
  all_day: true,
  start_at: null,
  end_at: null,
  start_date: '2027-01-01',
  end_date: '2027-01-01',
  timezone: 'Asia/Bangkok',
}

/** What the server has */
let stored: ItemWithDetails[]
let sent: Record<string, unknown>[]
let answerEdit: (body: Record<string, unknown>) => Response

beforeEach(() => {
  stored = [SERIES]
  sent = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const { pathname, searchParams } = new URL(request.url)
    if (request.method === 'POST') {
      const body = (await request.json()) as Record<string, unknown>
      sent.push(body)
      return answerEdit(body)
    }
    const id = searchParams.get('id')?.replace('eq.', '')
    const itemId = searchParams.get('item_id')?.replace('eq.', '')
    const isNextPage =
      searchParams.has('or') || searchParams.getAll('id').some((filter) => filter.startsWith('gt.'))
    if (isNextPage) return Response.json([])
    if (pathname.endsWith('/items')) {
      return Response.json(stored.filter((item) => id === undefined || item.id === id))
    }
    if (!pathname.endsWith('/occurrence_states')) return Response.json([])
    return Response.json(
      stored
        .filter((item) => itemId === undefined || item.id === itemId)
        .flatMap(({ id: item_id, states }) => states.map((state) => ({ ...state, item_id }))),
    )
  })
})

afterEach(() => {
  cleanup()
  forgetReplacements()
  vi.unstubAllGlobals()
})

const describeItems = (items: ItemWithDetails[] | undefined) =>
  items?.flatMap((item) => {
    const undated = getUndatedOccurrence(item, item.states)
    const all = undated ? [] : getOccurrencesByDate(item, item.states, '2026-12-28', '2027-01-08')
    return all.map(({ time, completedAt }) =>
      [time.allDay ? time.startDate : '', item.rrule ? 'series' : 'single', completedAt && 'done']
        .filter(Boolean)
        .join(' '),
    )
  })

function start() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(queryKeys.items, [SERIES])
  const notices = createNotices()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <NoticesContext value={notices}>{children}</NoticesContext>
    </QueryClientProvider>
  )
  const { result } = renderHook(
    () => ({
      items: useMovedItems(queryClient.getQueryData<ItemWithDetails[]>(queryKeys.items)),
      isMoving: useIsMoving(SERIES.id),
      move: useMoveOccurrence(client, null),
    }),
    { wrapper },
  )
  let resolveScope: (scope: Scope | null) => void = () => undefined
  const question = new Promise<Scope | null>((resolve) => {
    resolveScope = resolve
  })
  let ended = Promise.resolve()
  act(() => {
    ended = result.current.move(SERIES, KEY, FRIDAY, () => question)
  })
  return {
    result,
    notices,
    answer: async (scope: Scope | null) => {
      await act(async () => {
        resolveScope(scope)
        await ended
      })
    },
  }
}

const BEFORE = ['2026-12-28 series', '2026-12-30 series done', '2027-01-04 series', '2027-01-06 series']
const DURING = ['2026-12-28 series', '2027-01-04 series', '2027-01-06 series', '2027-01-01 single done']

test('shows the occurrence at its new place while the user is asked, and Cancel puts it back', async () => {
  const { result, answer, notices } = start()
  await waitFor(() => {
    expect(describeItems(result.current.items)).toEqual(DURING)
  })
  expect(result.current.isMoving).toBe(true)
  await answer(null)
  expect(describeItems(result.current.items)).toEqual(BEFORE)
  expect(result.current.isMoving).toBe(false)
  expect(sent).toEqual([])
  expect(notices.get()).toBeNull()
})

test('a failure puts it back and tells about it', async () => {
  answerEdit = () => Response.json({ code: '42501', message: 'no' }, { status: 403 })
  const { result, answer, notices } = start()
  await answer('this_only')
  expect(describeItems(result.current.items)).toEqual(BEFORE)
  expect(notices.get()).not.toBeNull()
})

test('for all future, the rule moves too, and nothing shows twice or nowhere', async () => {
  answerEdit = ({ p_new_id, payload }) => {
    const rest = { ...SERIES, rrule: 'FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261229', rev: 5, states: [] }
    const created = {
      ...SERIES,
      ...(payload as object),
      id: String(p_new_id),
      rev: 1,
      states: [
        { occurrence_key: '2027-01-01', completed_at: '2026-12-23T00:00:00Z', is_cancelled: false },
      ],
    } as ItemWithDetails
    stored = [created, rest]
    return Response.json([created, rest])
  }
  const { result, answer, notices } = start()
  await answer('all_future')
  expect(sent).toMatchObject([
    {
      p_key: KEY,
      p_scope: 'all_future',
      p_expected_rev: 4,
      payload: { rrule: 'FREQ=WEEKLY;BYDAY=WE,FR', start_date: '2027-01-01' },
    },
  ])
  expect(notices.get()).toBeNull()
  expect([...(describeItems(result.current.items) ?? [])].sort()).toEqual([
    '2026-12-28 series',
    '2027-01-01 series done',
    '2027-01-06 series',
    '2027-01-08 series',
  ])
})

test('dragged again during the first moment, only the last place counts', async () => {
  const { result, answer } = start()
  const thursday = { ...FRIDAY, start_date: '2026-12-31', end_date: '2026-12-31' }
  act(() => {
    void result.current.move(SERIES, KEY, thursday, () => new Promise(() => undefined))
  })
  const again = DURING.map((text) => text.replace('2027-01-01', '2026-12-31'))
  await waitFor(() => {
    expect(describeItems(result.current.items)).toEqual(again)
  })
  // The first one is taken back.
  await answer(null)
  expect(describeItems(result.current.items)).toEqual(again)
  expect(sent).toEqual([])
})

test('after a change of the weekdays, nobody knows where the later ones are', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const save = async (rrule: string) => {
    forgetReplacements()
    const saved = { ...SERIES, rrule, rev: 5 }
    answerEdit = () => {
      stored = [saved]
      return Response.json([saved])
    }
    const mutation = queryClient
      .getMutationCache()
      .build(queryClient, editOccurrenceMutation(client))
    await mutation.execute({
      item: SERIES,
      key: '2026-12-28',
      scope: 'all_future',
      newId: 'new',
      fields: { ...SERIES, rrule },
      tried: [],
    })
  }
  const later = { id: SERIES.id, key: KEY }
  await save('FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270201')
  expect(followReplacements(later)).toEqual(later)
  await save('FREQ=WEEKLY;BYDAY=MO,TU')
  expect(isUnknown(followReplacements(later))).toBe(true)
})

/**
 * Saves a series of every day from the given one on for all future, twice, because the first try has no
 * answer. Returns the number of replacements between both.
 */
async function saveAgain(key: string, days: [string, string], arrived: ItemWithDetails[]) {
  const series = { ...SERIES, rrule: 'FREQ=DAILY', states: [] }
  const on = (day: string) => ({ ...series, start_date: day, end_date: day })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const save = (day: string, tried: OccurrenceTry[]) =>
    queryClient
      .getMutationCache()
      .build(queryClient, editOccurrenceMutation(client))
      .execute({ item: series, key, scope: 'all_future', newId: 'new', fields: on(day), tried })
  const store = (saved: ItemWithDetails) => {
    stored = [saved, ...stored.filter(({ id }) => id !== saved.id)]
    return Response.json([saved])
  }
  const [first, second] = days
  stored = [series]
  answerEdit = () => {
    if (arrived.length > 0) stored = arrived
    return Response.error()
  }
  await expect(save(first, [])).rejects.toThrow()
  const since = countReplacements()
  answerEdit = ({ p_key, payload }) => {
    if (p_key === undefined) {
      return store({ ...on(second), id: (payload as { id: string }).id, rev: 6 })
    }
    if (arrived.length === 0) return store({ ...on(second), rev: 5 })
    return Response.json({ code: 'PT409', message: '' }, { status: 409 })
  }
  await save(second, [{ scope: 'all_future', fields: on(first) }])
  return since
}
const DAILY = { ...SERIES, rrule: 'FREQ=DAILY', states: [], rev: 5 }

test('saved again after a lost answer, a later one of the new list is not taken for another', async () => {
  const day = '2026-12-29'
  const since = await saveAgain('2026-12-28', [day, day], [{ ...DAILY, start_date: day, end_date: day }])
  // The list can be from before or after the first try.
  expect(isUnknown(followReplacements({ id: 'series', key: '2027-01-05' }, since))).toBe(true)
  for (const key of ['2026-12-28', day]) {
    expect(followReplacements({ id: 'series', key }, since)).toEqual({ id: 'series', key: day })
  }
})

test('saved again with another date, later ones do not keep the date of the first try', async () => {
  const since = await saveAgain(
    KEY,
    ['2026-12-31', '2027-01-01'],
    [
      { ...DAILY, id: 'new', rev: 1, start_date: '2026-12-31', end_date: '2026-12-31' },
      { ...DAILY, rrule: 'FREQ=DAILY;UNTIL=20261229' },
    ],
  )
  for (const id of ['new', 'series']) {
    expect(isUnknown(followReplacements({ id, key: '2027-01-05' }, since))).toBe(true)
  }
  const saved = { id: 'new', key: '2027-01-01' }
  expect(followReplacements({ id: 'series', key: KEY }, since)).toEqual(saved)
  expect(followReplacements({ id: 'new', key: '2026-12-31' }, since)).toEqual(saved)
})

test('when the first try has not arrived, later ones go along as usual', async () => {
  const since = await saveAgain('2026-12-28', ['2026-12-29', '2026-12-30'], [])
  expect(followReplacements({ id: 'series', key: '2027-01-05' }, since)).toEqual({
    id: 'series',
    key: '2027-01-07',
  })
})
