import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_TASK_PREFERENCES, type TaskPreferences } from '../../../shared/taskList'
import type { Session } from '../auth/session'

type Store = typeof import('./taskPreferences')

const CHOSEN: TaskPreferences = {
  groupBy: 'course',
  sortBy: 'priority',
  isReversed: true,
  filter: { categories: ['c1'], courses: ['biology', ''], priorities: [0, 3] },
  showsEvents: true,
}

/** As after a reload */
async function load(): Promise<Store> {
  vi.resetModules()
  return import('./taskPreferences')
}

const KEY = 'nudgly-tasks'
const store = (value: unknown) => {
  localStorage.setItem(KEY, JSON.stringify(value))
}

beforeEach(() => {
  localStorage.clear()
})

test('starts with the defaults and keeps what was chosen', async () => {
  const first = await load()
  expect(first.getTaskPreferences()).toEqual(DEFAULT_TASK_PREFERENCES)
  first.changeTaskPreferences({ groupBy: 'none' })
  first.changeTaskPreferences(CHOSEN)
  first.changeTaskPreferences({ groupBy: 'category' })
  expect((await load()).getTaskPreferences()).toEqual({ ...CHOSEN, groupBy: 'category' })
})

test('reset brings back everything', async () => {
  const { changeTaskPreferences, getTaskPreferences, resetTaskPreferences } = await load()
  changeTaskPreferences(CHOSEN)
  resetTaskPreferences()
  expect(getTaskPreferences()).toEqual(DEFAULT_TASK_PREFERENCES)
  expect(localStorage.getItem(KEY)).toBeNull()
})

test.each(['', '{', 'null', '7', '"none"', '[]', '{"filter":null}'])(
  'broken storage is the defaults: %s',
  async (text) => {
    localStorage.setItem(KEY, text)
    expect((await load()).getTaskPreferences()).toEqual(DEFAULT_TASK_PREFERENCES)
  },
)

test('only the parts that make no sense are the defaults', async () => {
  store({
    groupBy: 'color',
    sortBy: 'course',
    isReversed: 1,
    showsEvents: true,
    filter: { categories: 'c1', courses: ['biology', 3, 'biology'], priorities: [3, 4, '1', 1.5] },
    another: true,
  })
  expect((await load()).getTaskPreferences()).toEqual({
    groupBy: 'due-date',
    sortBy: 'course',
    isReversed: false,
    showsEvents: true,
    filter: { categories: [], courses: ['biology'], priorities: [3] },
  })
})

test('works without a storage', async () => {
  const { changeTaskPreferences, getTaskPreferences, resetTaskPreferences } = await load()
  const refuse = () => {
    throw new DOMException('no', 'SecurityError')
  }
  for (const name of ['getItem', 'setItem', 'removeItem'] as const) {
    vi.spyOn(Storage.prototype, name).mockImplementation(refuse)
  }
  expect(getTaskPreferences()).toEqual(DEFAULT_TASK_PREFERENCES)
  changeTaskPreferences(CHOSEN)
  expect(getTaskPreferences()).toEqual(CHOSEN)
  resetTaskPreferences()
  expect(getTaskPreferences()).toEqual(DEFAULT_TASK_PREFERENCES)
})

test('every place that shows them follows a change', async () => {
  const { changeTaskPreferences, useTaskPreferences } = await load()
  const { result } = renderHook(() => [useTaskPreferences(), useTaskPreferences()])
  act(() => {
    changeTaskPreferences({ sortBy: 'created' })
  })
  expect(result.current.map(({ sortBy }) => sortBy)).toEqual(['created', 'created'])
})

function createSession(isSignedIn: boolean) {
  let listener: () => void = () => undefined
  const session: Session = {
    isSignedIn: () => isSignedIn,
    subscribe: (next) => {
      listener = next
      return () => undefined
    },
    logIn: () => Promise.resolve(null),
    end: () => Promise.resolve(),
  }
  return {
    session,
    signOut: () => {
      isSignedIn = false
      listener()
    },
  }
}

test('they go when the session ends, however it ends', async () => {
  store(CHOSEN)
  const { forgetPreferencesAfter, getTaskPreferences } = await load()
  const { session, signOut } = createSession(true)
  forgetPreferencesAfter(session)
  expect(getTaskPreferences()).toEqual(CHOSEN)
  signOut()
  expect(localStorage.getItem(KEY)).toBeNull()
  expect(getTaskPreferences()).toEqual(DEFAULT_TASK_PREFERENCES)
})

test('they also go when the session ended while the app was closed', async () => {
  store(CHOSEN)
  const { forgetPreferencesAfter } = await load()
  forgetPreferencesAfter(createSession(false).session)
  expect(localStorage.getItem(KEY)).toBeNull()
})
