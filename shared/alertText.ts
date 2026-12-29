import {
  formatClock,
  formatDay,
  formatShortDate,
  formatShortWeekday,
  getMinutes,
  getYear,
} from './dateNames.ts'
import { getDueDate } from './dueDate.ts'
import { addDays, getLocalDate, getLocalMs, type LocalDate } from './localTime.ts'
import type { OccurrenceTime } from './recurrence.ts'

/** "Today", "Tomorrow" or "Mon, Dec 28", with the year when it is not the current one. */
function getDayName(date: LocalDate, today: LocalDate): string {
  if (date === today) return 'Today'
  if (date === addDays(today, 1)) return 'Tomorrow'
  return getYear(date) === getYear(today)
    ? `${formatShortWeekday(date)}, ${formatDay(date)}`
    : formatShortDate(date)
}

export interface AlertSubject {
  /** The name of the calendar */
  category: string
  kind: 'task' | 'event'
  /** Null for a task without a date. */
  time: OccurrenceTime | null
}

/**
 * The text below the title of a notification: "Homework · Due today at 23:59". Only the start of an event
 * counts, also when it has begun already. The timezone is the one of the user.
 */
export function getAlertText(
  { category, kind, time }: AlertSubject,
  now: Date,
  timezone: string,
): string {
  if (time === null) return category
  const day = getDayName(getDueDate(time, timezone), getLocalDate(now, timezone))
  const clock = time.allDay ? '' : ` at ${formatClock(getMinutes(getLocalMs(time.start, timezone)))}`
  if (kind === 'event') return `${category} · ${day}${clock}`
  const isWord = day === 'Today' || day === 'Tomorrow'
  return `${category} · Due ${isWord ? day.toLowerCase() : day}${clock}`
}
