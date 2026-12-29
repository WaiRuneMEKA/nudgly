import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createItem } from '../../../shared/testItems'
import * as taskList from '../../../shared/taskList'
import { CalendarDataContext, type CalendarData } from '../../data/calendarData'
import type { Category } from '../../data/categories'
import type { VisibleItem } from '../../data/visibleItems'
import { useDueCounts } from './useDueCounts'

const NOW = new Date(2026, 11, 23, 12)
const MINUTE = 60_000

const createTask = (id: string, category_id: string, start: Date) =>
  ({
    ...createItem({ start_at: start.toISOString() }),
    id,
    category_id,
    title: id,
    course: '',
    priority: 0,
    created_at: '2026-12-01T00:00:00Z',
    states: [],
  }) as unknown as VisibleItem

let data: CalendarData

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  data = {
    items: [],
    allItems: [
      createTask('late', 'c1', new Date(2026, 11, 22, 9)),
      createTask('soon', 'c2', new Date(2026, 11, 24, 0, 1)),
    ],
    categories: [
      { id: 'c1', name: 'Homework', is_visible: true },
      { id: 'c2', name: 'Project', is_visible: false },
    ] as Category[],
    isReady: true,
    loadFailed: false,
    retryLoading: () => undefined,
    setCompleted: () => undefined,
    setCategoryVisible: () => undefined,
    moveItem: () => Promise.resolve(),
  moveOccurrence: () => Promise.resolve(),
  }
})

afterEach(() => {
  vi.useRealTimers()
})

const Wrapper = ({ children }: { children: ReactNode }) => (
  <CalendarDataContext value={data}>{children}</CalendarDataContext>
)

test('counts again when the day changes', () => {
  const { result } = renderHook(() => useDueCounts(), { wrapper: Wrapper })
  expect(result.current).toEqual({ shown: 1, hidden: 0 })
  act(() => {
    vi.advanceTimersByTime(12 * 60 * MINUTE)
  })
  expect(result.current).toEqual({ shown: 1, hidden: 1 })
})

test('only calculates when the items or the minute change', () => {
  const count = vi.spyOn(taskList, 'getDueCounts')
  const { rerender } = renderHook(() => useDueCounts(), { wrapper: Wrapper })
  // The data is a new object whenever anything in it changes.
  data = { ...data }
  rerender()
  expect(count).toHaveBeenCalledTimes(1)
  act(() => {
    vi.advanceTimersByTime(MINUTE)
  })
  expect(count).toHaveBeenCalledTimes(2)
  data = { ...data, allItems: [] }
  rerender()
  expect(count).toHaveBeenCalledTimes(3)
})

test('there are no counts before the calendar was loaded', () => {
  data = { ...data, allItems: [], isReady: false }
  const { result } = renderHook(() => useDueCounts(), { wrapper: Wrapper })
  expect(result.current).toBeNull()
})
