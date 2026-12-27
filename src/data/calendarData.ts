import { createContext, useContext } from 'react'
import type { ScheduleColumns } from '../../shared/schedule'
import type { Category } from './categories'
import type { Completion } from './items'
import type { VisibleItem } from './visibleItems'

export interface CalendarData {
  /** Of the calendars that are switched on. Empty until isReady. */
  items: readonly VisibleItem[]
  /**
   * Also those of calendars that are switched off, which only the Tasks page shows. An item is the same
   * object in both lists. Empty until isReady.
   */
  allItems: readonly VisibleItem[]
  /** All of them, also those that are switched off. Empty until isReady. */
  categories: readonly Category[]
  /** False until the calendar was loaded once. No items must then not look like a free day. */
  isReady: boolean
  /** The last try to load failed. There can still be older items. */
  loadFailed: boolean
  retryLoading: () => void
  setCompleted: (occurrence: Completion) => void
  setCategoryVisible: (id: string, isVisible: boolean) => void
  /** Gives an item of this list another schedule. Ends with the answer and never rejects. */
  moveItem: (item: VisibleItem, schedule: ScheduleColumns) => Promise<void>
}

export const CalendarDataContext = createContext<CalendarData | null>(null)

export function useCalendarData(): CalendarData {
  const data = useContext(CalendarDataContext)
  if (!data) throw new Error('CalendarDataContext is missing')
  return data
}
