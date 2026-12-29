import { act, cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { createAllDay } from '../../../shared/testItems'
import { CalendarDataContext, type CalendarData } from '../../data/calendarData'
import type { Category } from '../../data/categories'
import {
  countReplacements,
  forgetReplacements,
  rememberReplacement,
} from '../../data/replacedOccurrences'
import type { VisibleItem } from '../../data/visibleItems'
import { createNotices, NoticesContext } from '../../lib/notices'
import { useTaskList } from './useTaskList'

afterEach(() => {
  cleanup()
  forgetReplacements()
})

test('Undo says from when its occurrence is, as the series can have moved since the tap', () => {
  const task = {
    ...createAllDay('2026-12-28', { rrule: 'FREQ=DAILY' }),
    id: 'i1',
    category_id: 'c1',
    title: 'Reading',
    course: '',
    priority: 0,
    created_at: '2026-12-01T00:00:00Z',
    states: [],
  } as unknown as VisibleItem
  const setCompleted = vi.fn<CalendarData['setCompleted']>()
  const data: CalendarData = {
    items: [task],
    allItems: [task],
    categories: [{ id: 'c1', name: 'Homework', is_visible: true }] as Category[],
    isReady: true,
    loadFailed: false,
    retryLoading: () => undefined,
    setCompleted,
    setCategoryVisible: () => undefined,
    moveItem: () => Promise.resolve(),
    moveOccurrence: () => Promise.resolve(),
  }
  const notices = createNotices()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <CalendarDataContext value={data}>
      <NoticesContext value={notices}>{children}</NoticesContext>
    </CalendarDataContext>
  )
  const move = (from: string, to: string) => {
    rememberReplacement({ id: 'i1', key: from }, { id: 'i1', key: to }, 'moved')
  }
  move('2026-12-27', '2026-12-28')
  const { result } = renderHook(() => useTaskList({ current: null }), { wrapper })
  const row = result.current.groups[0]?.rows[0]
  if (!row) throw new Error('No row')
  const { key } = row.occurrence
  const since = countReplacements()
  act(() => {
    result.current.toggle(row)
  })
  move('2026-12-28', '2026-12-29')
  act(() => {
    notices.get()?.action?.onPress?.()
  })
  expect(setCompleted).toHaveBeenCalledTimes(2)
  expect(setCompleted).toHaveBeenLastCalledWith({ itemId: 'i1', key, completed: false }, since)
})
