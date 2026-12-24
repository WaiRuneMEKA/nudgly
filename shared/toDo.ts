import { getDueDate, isOverdue } from './dueDate.ts'
import { addDays, getLocalDate } from './localTime.ts'
import {
  getOccurrencesByDate,
  getUndatedOccurrence,
  type DatedOccurrence,
  type Occurrence,
  type OccurrenceState,
  type ScheduledItem,
} from './recurrence.ts'

const MAX_OVERDUE_DAYS = 90
/** The database accepts no later dates. */
const LAST_DATE = '2199-12-31'

const isOpen = (occurrence: Occurrence) => occurrence.completedAt === null

/** Looks ahead in steps that get longer, because a series can repeat every day or every 8 years. */
function findNextOpen(
  item: ScheduledItem,
  states: readonly OccurrenceState[],
  from: string,
): DatedOccurrence | undefined {
  for (let start = from, days = 35; start <= LAST_DATE; days *= 4) {
    const end = addDays(start, days)
    const next = getOccurrencesByDate(item, states, start, end).find(isOpen)
    if (next) return next
    start = addDays(end, 1)
  }
  return undefined
}

/**
 * What the To Do list shows of a task. A task that does not repeat stays until it is completed. Of a
 * series, it shows the open occurrences that were due in the last 90 days and the next open one. The
 * timezone is the one of the screen.
 */
export function getToDoOccurrences(
  item: ScheduledItem,
  states: readonly OccurrenceState[],
  now: Date,
  timezone: string,
): Occurrence[] {
  if (item.kind !== 'task') return []
  const undated = getUndatedOccurrence(item, states)
  if (undated) return [undated].filter(isOpen)
  if (item.rrule === null) {
    return getOccurrencesByDate(item, states, '0000-01-01', LAST_DATE).filter(isOpen)
  }

  const today = getLocalDate(now, timezone)
  const oldest = addDays(today, -MAX_OVERDUE_DAYS)
  // Dates in the timezone of the item can differ by a day or two from those on the screen.
  const nearby = getOccurrencesByDate(item, states, addDays(oldest, -2), addDays(today, 2))
  const open = nearby.filter(isOpen)
  const overdue = open.filter(
    ({ time }) => isOverdue(time, now, timezone) && getDueDate(time, timezone) >= oldest,
  )
  const next =
    open.find(({ time }) => !isOverdue(time, now, timezone)) ??
    findNextOpen(item, states, addDays(today, 3))
  return next ? [...overdue, next] : overdue
}
