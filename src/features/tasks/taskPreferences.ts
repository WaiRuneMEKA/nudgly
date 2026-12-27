import { useSyncExternalStore } from 'react'
import {
  DEFAULT_TASK_PREFERENCES,
  GROUPINGS,
  SORTINGS,
  type TaskPreferences,
} from '../../../shared/taskList'
import type { Session } from '../auth/session'

export const TASK_PREFERENCES_KEY = 'nudgly-tasks'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Each part that makes no sense, or is missing in what an older version stored, is the default. */
function parsePreferences(text: string | null): TaskPreferences {
  let stored: unknown
  try {
    stored = JSON.parse(text ?? 'null')
  } catch {
    return DEFAULT_TASK_PREFERENCES
  }
  if (!isObject(stored)) return DEFAULT_TASK_PREFERENCES
  const { groupBy, sortBy, isReversed, showsEvents } = stored
  const filter = isObject(stored.filter) ? stored.filter : {}
  const readList = <Value>(list: unknown, isValid: (value: unknown) => value is Value) =>
    Array.isArray(list) ? [...new Set(list.filter(isValid))] : []
  const isText = (value: unknown) => typeof value === 'string'
  const isPriority = (value: unknown): value is number =>
    value === 0 || value === 1 || value === 2 || value === 3
  return {
    groupBy: GROUPINGS.find((choice) => choice === groupBy) ?? DEFAULT_TASK_PREFERENCES.groupBy,
    sortBy: SORTINGS.find((choice) => choice === sortBy) ?? DEFAULT_TASK_PREFERENCES.sortBy,
    isReversed: isReversed === true,
    filter: {
      categories: readList(filter.categories, isText),
      courses: readList(filter.courses, isText),
      priorities: readList(filter.priorities, isPriority),
    },
    showsEvents: showsEvents === true,
  }
}

function readStored(): TaskPreferences {
  try {
    return parsePreferences(localStorage.getItem(TASK_PREFERENCES_KEY))
  } catch {
    return DEFAULT_TASK_PREFERENCES
  }
}

/** Null until they are needed. All places that show them share them. */
let current: TaskPreferences | null = null
const listeners = new Set<() => void>()

function setCurrent(preferences: TaskPreferences | null) {
  current = preferences
  for (const listener of listeners) listener()
}

export const getTaskPreferences = (): TaskPreferences => (current ??= readStored())

/** Changes some of the choices and remembers all of them on this device. */
export function changeTaskPreferences(change: Partial<TaskPreferences>) {
  const next = { ...getTaskPreferences(), ...change }
  setCurrent(next)
  try {
    localStorage.setItem(TASK_PREFERENCES_KEY, JSON.stringify(next))
  } catch {
    // The storage is full or blocked. The choices then last until the page closes.
  }
}

/** Brings back the defaults, and leaves nothing on the device. */
export function resetTaskPreferences() {
  setCurrent(DEFAULT_TASK_PREFERENCES)
  try {
    localStorage.removeItem(TASK_PREFERENCES_KEY)
  } catch {
    // Without a storage, nothing is in it.
  }
}

/**
 * The names of courses in the filter are personal, so they go when the session ends, for whatever reason
 * it ends. It can also have ended while the app was closed.
 */
export function forgetPreferencesAfter(session: Session) {
  const forget = () => {
    if (!session.isSignedIn()) resetTaskPreferences()
  }
  forget()
  session.subscribe(forget)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** How the list of tasks is sorted, grouped and filtered on this device. */
export const useTaskPreferences = (): TaskPreferences =>
  useSyncExternalStore(subscribe, getTaskPreferences)
