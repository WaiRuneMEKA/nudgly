import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Session } from '../features/auth/session'
import { useNotices, type Notices } from '../lib/notices'
import { createAppClient } from '../lib/supabase'
import { useCalendarData, type CalendarData } from './calendarData'
import { CalendarDataProvider } from './CalendarDataProvider'
import { createQueryClient } from './queryClient'

const CATEGORY = { id: 'c1', is_visible: true, color: '#34C759' }
const ITEM = { id: 'i1', category_id: 'c1', title: 'Essay', kind: 'task' }

const SESSION: Session = {
  isSignedIn: () => true,
  subscribe: () => () => undefined,
  logIn: () => Promise.resolve(null),
  end: () => Promise.resolve(),
}

let tables: Record<string, object[]>
let requests: string[]
let fails: (path: string) => boolean
/** The request that toggles a task waits for this. */
let completionAnswer: Promise<Response>
/** The same for the requests that save an item, one after the other. */
let saveAnswers: Promise<Response>[]
let data: CalendarData
let notices: Notices

function Probe({ onData }: { onData: (data: CalendarData, notices: Notices) => void }) {
  const current = useCalendarData()
  const currentNotices = useNotices()
  useEffect(() => {
    onData(current, currentNotices)
  })
  return <p>{current.isReady ? 'ready' : 'waiting'}</p>
}

beforeEach(() => {
  tables = {
    user_settings: [{ timezone: 'Asia/Bangkok' }],
    categories: [CATEGORY],
    items: [ITEM],
    reminders: [],
    occurrence_states: [],
  }
  requests = []
  fails = () => false
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const { url } = new Request(input, init)
    const { pathname, searchParams } = new URL(url)
    const path = pathname.replace('/rest/v1/', '')
    requests.push(path)
    if (fails(path)) return Response.json({ code: '42501', message: 'no' }, { status: 403 })
    if (path === 'rpc/bootstrap_user') {
      tables.user_settings = [{ timezone: 'Asia/Bangkok' }]
      return new Response(null, { status: 204 })
    }
    if (path === 'rpc/set_occurrence_completed') return completionAnswer
    if (path === 'rpc/save_item') return saveAnswers.shift() ?? Response.error()
    const isNextPage = searchParams.has('id') || searchParams.has('or')
    return Response.json(isNextPage ? [] : (tables[path] ?? []))
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderData() {
  render(
    <CalendarDataProvider
      client={createAppClient({
        supabaseUrl: 'https://supabase.test',
        supabaseKey: 'sb_publishable_test',
        vapidPublicKey: '',
      })}
      queryClient={createQueryClient(SESSION)}
    >
      <Probe
        onData={(current, currentNotices) => {
          data = current
          notices = currentNotices
        }}
      />
    </CalendarDataProvider>,
  )
}

const count = (path: string) => requests.filter((request) => request === path).length
const getStates = () => data.items[0]?.states.map(({ occurrence_key }) => occurrence_key)

test('prepares the account of a new user once', async () => {
  tables.user_settings = []
  renderData()
  await screen.findByText('ready')
  await waitFor(() => {
    expect(count('user_settings')).toBeGreaterThan(1)
  })
  expect(count('rpc/bootstrap_user')).toBe(1)
})

test('an existing user is not prepared again', async () => {
  renderData()
  await screen.findByText('ready')
  expect(count('rpc/bootstrap_user')).toBe(0)
})

test('a failed load is reported and can be retried', async () => {
  fails = (path) => path === 'items'
  renderData()
  await waitFor(() => {
    expect(data.loadFailed).toBe(true)
  })
  expect(data.isReady).toBe(false)

  fails = () => false
  act(() => {
    data.retryLoading()
  })
  await screen.findByText('ready')
  expect(data.loadFailed).toBe(false)
})

test('offline, loading fails at once instead of waiting', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
  renderData()
  await waitFor(() => {
    expect(data.loadFailed).toBe(true)
  })
})

test('a completed task shows at once, and a failure takes back only that occurrence', async () => {
  let answerCompletion: (response: Response) => void = () => undefined
  completionAnswer = new Promise((resolve) => {
    answerCompletion = resolve
  })
  tables.occurrence_states = [
    {
      item_id: 'i1',
      occurrence_key: '2026-12-22',
      completed_at: 'x',
      is_cancelled: false,
    },
  ]
  renderData()
  await screen.findByText('ready')

  act(() => {
    data.setCompleted({ itemId: 'i1', key: '2026-12-23', completed: true })
  })
  await waitFor(() => {
    expect(getStates()).toEqual(['2026-12-22', '2026-12-23'])
  })
  expect(notices.get()).toBeNull()

  answerCompletion(Response.json({ code: '42501', message: 'no' }, { status: 403 }))
  await waitFor(() => {
    expect(notices.get()?.text).toBe('The change could not be saved.')
  })
  await waitFor(() => {
    expect(getStates()).toEqual(['2026-12-22'])
  })
})

test('a moved item shows its last place at once, and a failure takes it back', async () => {
  const stored = {
    ...ITEM,
    rev: 1,
    updated_at: 'x',
    deleted_at: null,
    all_day: true,
    start_at: null,
    end_at: null,
    start_date: '2026-12-22',
    end_date: '2026-12-22',
    timezone: 'Asia/Bangkok',
  }
  tables.items = [stored]
  tables.user_settings = [{ timezone: 'Asia/Bangkok', all_day_alert_time: '09:00:00' }]
  const answers: ((response: Response) => void)[] = []
  saveAnswers = [0, 1].map(() => new Promise((resolve) => answers.push(resolve)))
  renderData()
  await screen.findByText('ready')
  const getDay = () => data.items[0]?.start_date
  const move = (day: string) => {
    act(() => {
      const [item] = data.items
      if (!item) throw new Error('No item')
      const { all_day, start_at, end_at, timezone } = item
      const schedule = { all_day, start_at, end_at, timezone, start_date: day, end_date: day }
      void data.moveItem(item, schedule)
    })
    return waitFor(() => {
      expect(getDay()).toBe(day)
    })
  }

  await move('2026-12-23')
  await move('2026-12-24')
  // The second one waits for the first.
  expect(count('rpc/save_item')).toBe(1)
  const saved = { ...stored, rev: 2, start_date: '2026-12-23', end_date: '2026-12-23' }
  tables.items = [saved]
  answers[0]?.(Response.json([saved]))
  await waitFor(() => {
    expect(count('rpc/save_item')).toBe(2)
  })
  expect(getDay()).toBe('2026-12-24')
  expect(notices.get()).toBeNull()

  answers[1]?.(Response.json({ code: '42501', message: 'no' }, { status: 403 }))
  await waitFor(() => {
    expect(notices.get()?.text).toBe('The change could not be saved.')
  })
  // Not where it was at first: that far, the first move was saved.
  await waitFor(() => {
    expect(getDay()).toBe('2026-12-23')
  })
})

test('a task of a hidden calendar is only among all items, also with a tap on its way', async () => {
  completionAnswer = new Promise(() => undefined)
  tables.categories = [CATEGORY, { id: 'c2', is_visible: false, color: '#FF3B30' }]
  tables.items = [ITEM, { ...ITEM, id: 'i2', category_id: 'c2' }]
  renderData()
  await screen.findByText('ready')
  expect(data.items.map(({ id }) => id)).toEqual(['i1'])
  expect(data.allItems.map(({ id, color }) => [id, color])).toEqual([
    ['i1', '#34C759'],
    ['i2', '#FF3B30'],
  ])
  const [first] = data.allItems
  expect(data.items[0]).toBe(first)

  act(() => {
    data.setCompleted({ itemId: 'i2', key: 'single', completed: true })
  })
  await waitFor(() => {
    expect(data.allItems[1]?.states).toMatchObject([{ occurrence_key: 'single' }])
  })
  expect(data.allItems[0]).toBe(first)
})
