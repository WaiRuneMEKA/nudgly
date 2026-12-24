import type { DayEntry } from '../../../../shared/calendarDays'

// In CSS pixels, measured on iOS 18.

export type MonthStyle = 'compact' | 'stacked' | 'details' | 'list'

export const WEEK_HEIGHTS: Record<MonthStyle, number> = {
  list: 51,
  compact: 69,
  stacked: 89,
  details: 119,
}

export const ROW_HEIGHT = 48
const TIMED_ROW_HEIGHT = 69

/** Rows with a start and an end are higher. */
export function getRowHeight({ isAllDay, end }: DayEntry): number {
  return isAllDay || end === null ? ROW_HEIGHT : TIMED_ROW_HEIGHT
}
