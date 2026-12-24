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
