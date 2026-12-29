import { getFirstEntry, type CalendarItem } from './calendarDays.ts'
import {
  formatFullDate,
  formatLongDate,
  formatMediumDate,
  formatMinutes,
  formatShortDate,
} from './dateNames.ts'
import { addDays, countDays, isLocalDate } from './localTime.ts'
import type { Occurrence } from './recurrence.ts'
import { describeRepeat, readRepeatRule, type Repeat } from './repeatChoices.ts'
import { getScheduleType, type Schedule } from './schedule.ts'

/** "Never" or "Every week on Mon and Wed", as the value of a row. */
export function getRepeatText(repeat: Repeat): string {
  const text = describeRepeat(repeat)
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * When something takes place, in one line: "Dec 26, 2026" and "10:00 – 11:00". The long form has the
 * weekday. For several days with times, all of it is in the date.
 */
export function getScheduleLine(
  schedule: Schedule,
  isLong = false,
): { date: string; time: string } {
  const { kind, startDate, startTime, endDate, endTime } = schedule
  const format = isLong ? formatFullDate : formatMediumDate
  const type = getScheduleType(schedule)
  if (type === 'undated') return { date: 'No date', time: '' }
  const start = format(startDate)
  if (kind === 'task') return { date: `Due ${start}`, time: type === 'timed' ? startTime : '' }
  if (type === 'all-day') {
    return endDate === startDate
      ? { date: start, time: 'All day' }
      : { date: `${formatMediumDate(startDate)} – ${formatMediumDate(endDate)}`, time: 'All day' }
  }
  // An event until midnight does not reach the next day.
  const isSameDay =
    endDate === startDate || (endTime === '00:00' && endDate === addDays(startDate, 1))
  return isSameDay
    ? { date: start, time: `${startTime} – ${endTime}` }
    : {
        date: `${formatMediumDate(startDate)} ${startTime} – ${formatMediumDate(endDate)} ${endTime}`,
        time: '',
      }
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
  const { key, time, ...rest } = occurrence
  if (item.rrule === null || time === null || !isLocalDate(key)) return lines
  const { first } = getFirstEntry(item, { ...rest, key, time }, timezone)
  const repeat = readRepeatRule(item.rrule, countDays(key, first))
  return [...lines, repeat ? `Repeats ${describeRepeat(repeat)}` : 'Repeats']
}
