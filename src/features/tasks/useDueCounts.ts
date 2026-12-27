import { useMemo } from 'react'
import { getDueCounts, type TaskCounts } from '../../../shared/taskList'
import { useCalendarData } from '../../data/calendarData'
import { getDeviceTimezone } from '../../lib/timezone'
import { useNow } from '../../lib/useNow'

/**
 * The numbers for the badge of Tasks, or null until the calendar was loaded. What uses this renders with
 * every minute, so it should be the badge itself and not the bar around it.
 */
export function useDueCounts(): TaskCounts | null {
  const { allItems, categories, isReady } = useCalendarData()
  const now = useNow()
  const timezone = getDeviceTimezone()
  return useMemo(
    () => (isReady ? getDueCounts(allItems, categories, now, timezone) : null),
    [allItems, categories, isReady, now, timezone],
  )
}
