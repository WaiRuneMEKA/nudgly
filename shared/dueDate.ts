import { addDays, getLocalDate, toLocalMs, type LocalDate } from './localTime.ts'
import type { OccurrenceTime } from './recurrence.ts'

/** In the order in which the Tasks page shows them, except for "completed". */
export type DueGroup =
  | 'overdue'
  | 'today'
  | 'this-week'
  | 'next-week'
  | 'later'
  | 'no-date'
  | 'completed'

/** The date on which a task is due, as seen in the given timezone. */
export function getDueDate(due: OccurrenceTime, timezone: string): LocalDate {
  // All-day dates are the same everywhere.
  return due.allDay ? due.startDate : getLocalDate(due.start, timezone)
}

/** A task without a time is due at the end of its day. */
export function isOverdue(due: OccurrenceTime, now: Date, timezone: string): boolean {
  return due.allDay ? due.startDate < getLocalDate(now, timezone) : due.start < now
}

function getSunday(date: LocalDate): LocalDate {
  return addDays(date, (7 - new Date(toLocalMs(date)).getUTCDay()) % 7)
}

/** The timezone is the one of the screen. Every task is in exactly one group. */
export function getDueGroup(
  task: { time: OccurrenceTime | null; completedAt: string | null },
  now: Date,
  timezone: string,
): DueGroup {
  if (task.completedAt !== null) return 'completed'
  if (task.time === null) return 'no-date'
  if (isOverdue(task.time, now, timezone)) return 'overdue'

  const today = getLocalDate(now, timezone)
  const dueDate = getDueDate(task.time, timezone)
  const sunday = getSunday(today)
  if (dueDate === today) return 'today'
  if (dueDate <= sunday) return 'this-week'
  return dueDate <= addDays(sunday, 7) ? 'next-week' : 'later'
}
