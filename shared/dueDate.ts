import { addDays, getLocalDate, getWeekStart, type LocalDate } from './localTime.ts'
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

/** The last day of the week, which starts on Sunday. */
function getSaturday(date: LocalDate): LocalDate {
  return addDays(getWeekStart(date), 6)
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
  const saturday = getSaturday(today)
  if (dueDate === today) return 'today'
  if (dueDate <= saturday) return 'this-week'
  return dueDate <= addDays(saturday, 7) ? 'next-week' : 'later'
}
