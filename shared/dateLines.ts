import { getFirstEntry, type CalendarItem } from './calendarDays.ts'
import { formatLongDate, formatMinutes, formatShortDate } from './dateNames.ts'
import type { Occurrence } from './recurrence.ts'
import { parseRepeatRule } from './repeatRule.ts'

const FREQUENCIES = {
  daily: 'every day',
  weekly: 'every week',
  monthly: 'every month',
  yearly: 'every year',
} as const

function getRepeatLine(rrule: string): string {
  const rule = parseRepeatRule(rrule)
  if (!rule) return 'Repeats'
  const frequency =
    rule.frequency === 'weekly' && rule.interval === 2
      ? 'every 2 weeks'
      : FREQUENCIES[rule.frequency]
  return `Repeats ${frequency}${rule.until === null ? '' : ` until ${formatShortDate(rule.until)}`}`
}

/** When an item takes place, in words, as below the title in its details. */
function getTimeLines(
  item: CalendarItem,
  { time, ...rest }: Occurrence,
  timezone: string,
): string[] {
  if (time === null) return ['No date']
  const { entry, first, last } = getFirstEntry(item, { ...rest, time }, timezone)
  if (item.kind === 'task') {
    const due = `Due ${formatLongDate(first)}`
    return time.allDay ? [due] : [due, `at ${formatMinutes(entry.start)}`]
  }
  if (time.allDay) {
    return first === last
      ? [formatLongDate(first), 'All day']
      : [`All day from ${formatShortDate(first)}`, `to ${formatShortDate(last)}`]
  }
  const start = `from ${formatMinutes(entry.start)}`
  if (first === last) {
    return [formatLongDate(first), `${start} to ${formatMinutes(entry.end ?? entry.start)}`]
  }
  const end = getFirstEntry(
    item,
    // The end alone. Midnight belongs to the next day here, and not to the last day of the event.
    { ...rest, time: { allDay: false, start: time.end ?? time.start, end: null } },
    timezone,
  )
  return [
    `${start} ${formatShortDate(first)}`,
    `to ${formatMinutes(end.entry.start)} ${formatShortDate(end.first)}`,
  ]
}

export function getDateLines(
  item: CalendarItem,
  occurrence: Occurrence,
  timezone: string,
): string[] {
  const lines = getTimeLines(item, occurrence, timezone)
  return item.rrule === null ? lines : [...lines, getRepeatLine(item.rrule)]
}
