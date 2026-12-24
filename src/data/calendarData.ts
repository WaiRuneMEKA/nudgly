import { createContext, useContext } from 'react'
import type { Completion } from './items'
import type { VisibleItem } from './visibleItems'

export interface CalendarData {
  /** Of the calendars that are switched on. Empty until isReady. */
  items: readonly VisibleItem[]
  /** False until the calendar was loaded once. No items must then not look like a free day. */
  isReady: boolean
  /** The last try to load failed. There can still be older items. */
  loadFailed: boolean
  retryLoading: () => void
  setCompleted: (occurrence: Completion) => void
}

export const CalendarDataContext = createContext<CalendarData | null>(null)

export function useCalendarData(): CalendarData {
  const data = useContext(CalendarDataContext)
  if (!data) throw new Error('CalendarDataContext is missing')
  return data
}
