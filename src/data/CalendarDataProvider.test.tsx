import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Session } from '../features/auth/session'
import { useNotices, type Notices } from '../lib/notices'
import { createAppClient } from '../lib/supabase'
import { useCalendarData, type CalendarData } from './calendarData'
import { CalendarDataProvider } from './CalendarDataProvider'
import { editOccurrenceMutation, type OccurrenceSave } from './occurrences'
import { forgetLostSaves, SAVE_KEY, startReading } from './pendingSaves'
import { createQueryClient } from './queryClient'
import { countReplacements, forgetReplacements, rememberReplacement } from './replacedOccurrences'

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
/** What the requests that toggle a task have sent */
let completions: unknown[]
let fails: (path: string) => boolean
/** The request that toggles a task waits for this. */
let completionAnswer: Promise<Response>
/** The same for the requests that save an item, one after the other. */
let saveAnswers: Promise<Response>[]
/** The same for the request that moves an occurrence. */
let editAnswer: Promise<Response>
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
  completions = []
  fails = () => false
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const { url } = request
    const { pathname, searchParams } = new URL(url)
    const path = pathname.replace('/rest/v1/', '')
    requests.push(path)
    if (fails(path)) return Response.json({ code: '42501', message: 'no' }, { status: 403 })
    if (path === 'rpc/bootstrap_user') {
      tables.user_settings = [{ timezone: 'Asia/Bangkok' }]
      return new Response(null, { status: 204 })
    }
    if (path === 'rpc/set_occurrence_completed') {
      completions.push(await request.json())
      return (await completionAnswer).clone()
    }
    if (path === 'rpc/edit_occurrence') return editAnswer
    if (path === 'rpc/save_item') return saveAnswers.shift() ?? Response.error()
    const isNextPage = searchParams.has('id') || searchParams.has('or')
    return Response.json(isNextPage ? [] : (tables[path] ?? []))
  })
})

afterEach(() => {
  cleanup()
  forgetReplacements()
  forgetLostSaves()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderData() {
  const client = createAppClient({
    supabaseUrl: 'https://supabase.test',
    supabaseKey: 'sb_publishable_test',
    vapidPublicKey: '',
  })
  const queryClient = createQueryClient(SESSION)
  render(
    <CalendarDataProvider
      client={client}
      queryClient={queryClient}
    >
      <Probe
        onData={(current, currentNotices) => {
          data = current
          notices = currentNotices
        }}
      />
    </CalendarDataProvider>,
  )
  return { client, queryClient }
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

test('a tap that is taken back or tried again follows its occurrence, or is not sent', async () => {
  tables.items = [
    {
      ...ITEM,
      deleted_at: null,
      all_day: true,
      start_at: null,
      end_at: null,
      start_date: '2026-12-20',
      end_date: '2026-12-20',
      timezone: 'Asia/Bangkok',
      rrule: 'FREQ=DAILY',
    },
  ]
  completionAnswer = Promise.reject(new TypeError('Load failed'))
  completionAnswer.catch(() => undefined)
  renderData()
  await screen.findByText('ready')
  const move = (from: string, to: string, id = 'i1') => {
    rememberReplacement({ id: 'i1', key: from }, { id, key: to }, 'moved')
  }
  const waitForFailure = () =>
    waitFor(() => {
      expect(notices.get()?.text).toBe('The change could not be saved.')
    })
  const retry = () => {
    act(() => {
      const action = notices.get()?.action
      notices.dismiss()
      action?.onPress?.()
    })
  }
  const tap = { itemId: 'i1', key: '2026-12-22', completed: true, completedAt: 'x' }
  const sent = { p_item_id: 'i1', p_completed: true, p_completed_at: 'x' }

  act(() => {
    data.setCompleted(tap)
  })
  await waitForFailure()
  // The whole series moves by a day, so another one is at the old date.
  move('2026-12-21', '2026-12-22')
  retry()
  await waitForFailure()
  move('2026-12-21', '2026-12-22')
  retry()
  await waitForFailure()
  expect(completions).toEqual([
    { ...sent, p_key: '2026-12-22' },
    { ...sent, p_key: '2026-12-23' },
    { ...sent, p_key: '2026-12-24' },
  ])

  // Undo, for a tap from before both
  notices.dismiss()
  act(() => {
    data.setCompleted(tap, 0)
  })
  await waitForFailure()
  expect(completions.at(-1)).toEqual({ ...sent, p_key: '2026-12-24' })

  // Now it is in an item that is not in the list.
  move('2026-12-24', '2026-12-24', 'i2')
  retry()
  await waitForFailure()
  expect(notices.get()?.action?.label).not.toBe('Retry')
  expect(completions).toHaveLength(4)
})

/** A series of every day and answers that the test gives, for a move of all later ones by one day */
function prepareMove() {
  const series = {
    ...ITEM,
    rev: 1,
    updated_at: 'x',
    deleted_at: null,
    all_day: true,
    start_at: null,
    end_at: null,
    start_date: '2026-12-20',
    end_date: '2026-12-20',
    timezone: 'Asia/Bangkok',
    rrule: 'FREQ=DAILY',
  }
  tables.items = [series]
  tables.user_settings = [{ timezone: 'Asia/Bangkok', all_day_alert_time: '09:00:00' }]
  completionAnswer = new Promise(() => undefined)
  let answer: (response: Response) => void = () => undefined
  editAnswer = new Promise((resolve) => {
    answer = resolve
  })
  const move = async () => {
    act(() => {
      const [item] = data.items
      if (!item) throw new Error('No item')
      const { all_day, start_at, end_at, timezone } = item
      const day = '2026-12-21'
      const schedule = { all_day, start_at, end_at, timezone, start_date: day, end_date: day }
      void data.moveOccurrence(item, '2026-12-20', schedule, () => Promise.resolve('all_future'))
    })
    await waitFor(() => {
      expect(count('rpc/edit_occurrence')).toBe(1)
    })
  }
  const moved = { ...series, rev: 2, start_date: '2026-12-21', end_date: '2026-12-21' }
  return {
    move,
    save: () => {
      tables.items = [moved]
      answer(Response.json([moved]))
    },
    refuse: () => {
      answer(Response.json({ code: '42501', message: 'no' }, { status: 403 }))
    },
    lose: () => {
      answer(Response.error())
    },
  }
}

test('taps during a move show at once, wait for it and go to their occurrences', async () => {
  const { move, save } = prepareMove()
  renderData()
  await screen.findByText('ready')
  await move()
  act(() => {
    data.setCompleted({ itemId: 'i1', key: '2026-12-22', completed: true })
    data.setCompleted({ itemId: 'i1', key: '2026-12-23', completed: true })
    data.setCompleted({ itemId: 'i1', key: '2026-12-22', completed: false })
  })
  await waitFor(() => {
    expect(getStates()).toContain('2026-12-23')
  })
  expect(getStates()).not.toContain('2026-12-22')
  expect(completions).toEqual([])

  completionAnswer = Promise.resolve(Response.json([{ ...ITEM, rev: 2 }]))
  save()
  await waitFor(() => {
    expect(completions).toEqual([
      { p_item_id: 'i1', p_key: '2026-12-23', p_completed: true },
      { p_item_id: 'i1', p_key: '2026-12-24', p_completed: true },
      { p_item_id: 'i1', p_key: '2026-12-23', p_completed: false },
    ])
  })
})

test('a tap during a move that is saved shows at the new date before its own answer', async () => {
  const { move, save } = prepareMove()
  renderData()
  await screen.findByText('ready')
  await move()
  act(() => {
    data.setCompleted({ itemId: 'i1', key: '2026-12-22', completed: true })
  })
  save()
  await waitFor(() => {
    expect(getStates()).toEqual(['2026-12-23'])
  })
})

test('a tap waits for a form in the same way', async () => {
  const { save } = prepareMove()
  const { client, queryClient } = renderData()
  await screen.findByText('ready')
  const [item] = data.items
  if (!item) throw new Error('No item')
  const day = '2026-12-21'
  const saving = queryClient
    .getMutationCache()
    .build(queryClient, editOccurrenceMutation(client))
    .execute({
      item,
      key: '2026-12-20',
      scope: 'all_future',
      newId: 'new',
      fields: { ...item, start_date: day, end_date: day },
      tried: [],
    })
  act(() => {
    data.setCompleted({ itemId: 'i1', key: '2026-12-22', completed: true })
  })
  await waitFor(() => {
    expect(getStates()).toContain('2026-12-22')
  })
  expect(completions).toEqual([])
  await act(async () => {
    save()
    await saving
  })
  await waitFor(() => {
    expect(completions).toEqual([{ p_item_id: 'i1', p_key: '2026-12-23', p_completed: true }])
  })
})

test('a tap also waits for the item that has got its occurrence', async () => {
  prepareMove()
  tables.items = [ITEM, { ...ITEM, id: 'i2', rrule: null, deleted_at: null }]
  const { queryClient } = renderData()
  await screen.findByText('ready')
  const save = (id: string) => {
    let finish: () => void = () => undefined
    const answer = new Promise<void>((resolve) => {
      finish = resolve
    })
    const options = { mutationKey: SAVE_KEY, mutationFn: () => answer }
    void queryClient.getMutationCache().build(queryClient, options).execute({ item: { id } })
    return () => act(async () => {
      finish()
      await answer
    })
  }
  const finishFirst = save('i1')
  const finishSecond = save('i2')
  act(() => {
    data.setCompleted({ itemId: 'i1', key: '2026-12-22', completed: true })
  })
  rememberReplacement({ id: 'i1', key: '2026-12-22' }, { id: 'i2', key: 'single' })
  await finishFirst()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(completions).toEqual([])
  await finishSecond()
  await waitFor(() => {
    expect(completions).toEqual([{ p_item_id: 'i2', p_key: 'single', p_completed: true }])
  })
})

test('after a move that was refused, a tap keeps its date', async () => {
  const { move, refuse } = prepareMove()
  renderData()
  await screen.findByText('ready')
  await move()
  act(() => {
    data.setCompleted({ itemId: 'i1', key: '2026-12-22', completed: true })
  })
  await waitFor(() => {
    expect(getStates()).toContain('2026-12-22')
  })
  expect(completions).toEqual([])
  refuse()
  await waitFor(() => {
    expect(completions).toEqual([{ p_item_id: 'i1', p_key: '2026-12-22', p_completed: true }])
  })
})

test('a tap during a move whose answer is lost is not sent', async () => {
  const { move, lose } = prepareMove()
  renderData()
  await screen.findByText('ready')
  await move()
  act(() => {
    data.setCompleted({ itemId: 'i1', key: '2026-12-22', completed: true, completedAt: 'x' })
  })
  await waitFor(() => {
    expect(getStates()).toContain('2026-12-22')
  })
  lose()
  await waitFor(() => {
    expect(getStates()).not.toContain('2026-12-22')
  })
  expect(completions).toEqual([])
  // Another try would be just as uncertain.
  expect(notices.get()?.action?.label).not.toBe('Retry')
})

const waitForSaveFailed = () =>
  waitFor(() => {
    expect(notices.get()?.text).toBe('The change could not be saved.')
  })

test('none of several taps during a move whose answer is lost is sent', async () => {
  const { move, lose } = prepareMove()
  renderData()
  await screen.findByText('ready')
  await move()
  act(() => {
    data.setCompleted({ itemId: 'i1', key: '2026-12-22', completed: true })
    data.setCompleted({ itemId: 'i1', key: '2026-12-24', completed: true })
  })
  await waitFor(() => {
    expect(getStates()).toEqual(expect.arrayContaining(['2026-12-22', '2026-12-24']))
  })
  lose()
  await waitFor(() => {
    expect(getStates()).toEqual([])
  })
  expect(completions).toEqual([])
})

test('after a move whose answer is lost, taps are sent again when a new list is there', async () => {
  const { move, lose } = prepareMove()
  renderData()
  await screen.findByText('ready')
  await move()
  const since = countReplacements()
  fails = (path) => path === 'items'
  lose()
  await waitForSaveFailed()
  await waitFor(() => {
    expect(data.loadFailed).toBe(true)
  })
  notices.dismiss()

  // The old list is still on the screen. The tap fails like any other, and the list is read again.
  const tap = { itemId: 'i1', key: '2026-12-24', completed: true }
  const reads = count('items')
  act(() => {
    data.setCompleted(tap)
  })
  await waitForSaveFailed()
  expect(getStates()).toEqual([])
  expect(completions).toEqual([])
  await waitFor(() => {
    expect(count('items')).toBeGreaterThan(reads)
  })

  fails = () => false
  act(() => {
    data.retryLoading()
  })
  await waitFor(() => {
    expect(data.loadFailed).toBe(false)
  })
  notices.dismiss()
  // Undo and Retry of a tap from before that
  act(() => {
    data.setCompleted({ ...tap, completedAt: 'x' }, since)
  })
  await waitForSaveFailed()
  expect(notices.get()?.action?.label).not.toBe('Retry')
  expect(completions).toEqual([])

  act(() => {
    data.setCompleted(tap)
  })
  await waitFor(() => {
    expect(completions).toEqual([{ p_item_id: 'i1', p_key: '2026-12-24', p_completed: true }])
  })
})

test('after a move that could not be read, a tap on the old list is not sent', async () => {
  const { move, save } = prepareMove()
  renderData()
  await screen.findByText('ready')
  await move()
  fails = (path) => path === 'items'
  save()
  await waitFor(() => {
    expect(data.loadFailed).toBe(true)
  })
  const tap = { itemId: 'i1', key: '2026-12-24', completed: true }
  act(() => {
    data.setCompleted(tap)
  })
  await waitForSaveFailed()
  expect(completions).toEqual([])

  fails = () => false
  act(() => {
    data.retryLoading()
  })
  await waitFor(() => {
    expect(data.items[0]?.start_date).toBe('2026-12-21')
  })
  act(() => {
    data.setCompleted(tap)
  })
  await waitFor(() => {
    expect(completions).toEqual([{ p_item_id: 'i1', p_key: '2026-12-24', p_completed: true }])
  })
})

test.each(['saved', 'refused'] as const)(
  'a list that has a move already waits for its answer (%s)',
  async (answer) => {
    const { move, save, refuse } = prepareMove()
    const { queryClient } = renderData()
    await screen.findByText('ready')
    await move()
    // Another request reads what the server has made of the move, before the app knows about it.
    const [series] = tables.items ?? []
    tables.items = [{ ...series, rev: 2, start_date: '2026-12-21', end_date: '2026-12-21' }]
    const read = count('occurrence_states')
    void queryClient.invalidateQueries({ queryKey: ['items'] })
    await waitFor(() => {
      expect(count('occurrence_states')).toBe(read + 1)
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(data.items[0]?.start_date).toBe('2026-12-20')

    // A tap on the list from before moves along once.
    act(() => {
      data.setCompleted({ itemId: 'i1', key: '2026-12-24', completed: true })
    })
    if (answer === 'saved') save()
    else refuse()
    const p_key = answer === 'saved' ? '2026-12-25' : '2026-12-24'
    await waitFor(() => {
      expect(completions).toEqual([{ p_item_id: 'i1', p_key, p_completed: true }])
    })
    await waitFor(() => {
      expect(data.items[0]?.start_date).toBe('2026-12-21')
    })
  },
)

test('a tap while a save that was lost is tried again is not sent to another day', async () => {
  prepareMove()
  const { client, queryClient } = renderData()
  await screen.findByText('ready')
  const [item] = data.items
  const [series] = tables.items ?? []
  if (!item) throw new Error('No item')
  const fetchAll = globalThis.fetch
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(new Request(input, init).url)
    const isOne = pathname.endsWith('/items') && searchParams.getAll('id').join() === `eq.${item.id}`
    return isOne ? Promise.resolve(Response.json(tables.items)) : fetchAll(input, init)
  })

  // The first occurrence goes to the day before, and all later ones with it. The answer is lost.
  const fields = { ...item, start_date: '2026-12-19', end_date: '2026-12-19' }
  const scope = 'all_future' as const
  const save = (tried: OccurrenceSave['tried']) =>
    queryClient
      .getMutationCache()
      .build(queryClient, editOccurrenceMutation(client))
      .execute({ item, key: '2026-12-20', scope, newId: 'new', fields, tried })
  tables.items = [{ ...series, rev: 2, start_date: '2026-12-19', end_date: '2026-12-19' }]
  editAnswer = Promise.resolve(Response.error())
  await act(() => expect(save([])).rejects.toThrow())
  await waitFor(() => {
    expect(data.items[0]?.start_date).toBe('2026-12-19')
  })

  let answer: (response: Response) => void = () => undefined
  editAnswer = new Promise((resolve) => {
    answer = resolve
  })
  const again = save([{ scope, fields }])
  const tap = { itemId: 'i1', key: '2026-12-20', completed: true }
  act(() => {
    data.setCompleted(tap)
  })
  await act(async () => {
    answer(Response.json({ code: 'PT409', message: 'conflict' }, { status: 409 }))
    await again
  })
  await waitForSaveFailed()
  expect(completions).toEqual([])

  act(() => {
    data.setCompleted(tap)
  })
  await waitFor(() => {
    expect(completions).toEqual([{ p_item_id: 'i1', p_key: '2026-12-20', p_completed: true }])
  })
})

test('a list without a change of the item does not wait for a save', async () => {
  const { move } = prepareMove()
  const { queryClient } = renderData()
  await screen.findByText('ready')
  await move()
  const [series] = tables.items ?? []
  tables.items = [series ?? {}, { ...series, id: 'i2' }]
  void queryClient.invalidateQueries({ queryKey: ['items'] })
  await waitFor(() => {
    expect(data.items).toHaveLength(2)
  })
})

test('a list that was asked for before the answer was lost does not count as a new one', async () => {
  const { move, lose } = prepareMove()
  renderData()
  await screen.findByText('ready')
  await move()
  const endReading = startReading()
  fails = (path) => path === 'items'
  lose()
  await waitForSaveFailed()
  endReading()
  notices.dismiss()
  act(() => {
    data.setCompleted({ itemId: 'i1', key: '2026-12-24', completed: true })
  })
  await waitForSaveFailed()
  expect(completions).toEqual([])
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
