import type { Reminder } from './alerts.ts'
import {
  formatClock,
  formatMediumDate,
  formatMinutes,
  getMinutes,
  parseClock,
} from './dateNames.ts'
import { getLocalMs, toInstant, toLocalDate, toLocalMs, type LocalDate } from './localTime.ts'
import { getScheduleType, type Schedule, type ScheduleType } from './schedule.ts'

export const MAX_ALERTS = 10
const DAY_MINUTES = 1440

/** What iOS offers. */
export const MINUTE_CHOICES = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080] as const
export const DAY_CHOICES = [0, 1, 2, 7] as const

const EMPTY = { minutes_before: null, days_before: null, at_time: null, remind_at: null }

export const createRelativeAlert = (minutes: number): Reminder => ({
  ...EMPTY,
  type: 'relative',
  minutes_before: minutes,
})

export const createAllDayAlert = (days: number, time: string): Reminder => ({
  ...EMPTY,
  type: 'all_day',
  days_before: days,
  at_time: time.slice(0, 5),
})

/** The date and time are those of a clock in the timezone. */
export const createFixedAlert = (date: LocalDate, time: string, timezone: string): Reminder => ({
  ...EMPTY,
  type: 'absolute',
  remind_at: toInstant(toLocalMs(date) + parseClock(time) * 60_000, timezone).toISOString(),
})

export function readFixedAlert(
  alert: Reminder,
  timezone: string,
): { date: LocalDate; time: string } {
  const local = getLocalMs(new Date(alert.remind_at ?? 0), timezone)
  return { date: toLocalDate(local), time: formatClock(getMinutes(local)) }
}

/** One text per alert. Two alerts with the same text mean the same. */
export function getAlertKey(alert: Reminder): string {
  switch (alert.type) {
    case 'relative':
      return `relative ${alert.minutes_before}`
    case 'all_day':
      return `all_day ${alert.days_before} ${alert.at_time?.slice(0, 5)}`
    case 'absolute':
      return `absolute ${Date.parse(alert.remind_at ?? '')}`
  }
}

/** For saving. While someone chooses, two alerts can be the same for a moment. */
export const uniqueAlerts = (alerts: readonly Reminder[]): Reminder[] => [
  ...new Map(alerts.map((alert) => [getAlertKey(alert), alert])).values(),
]

const TYPE_ORDER = ['relative', 'all_day', 'absolute'] as const

/** The one closest to the item first, and those at a fixed time last. */
export function sortAlerts(alerts: readonly Reminder[]): Reminder[] {
  const getValue = ({ minutes_before, days_before, remind_at }: Reminder) =>
    minutes_before ?? days_before ?? Date.parse(remind_at ?? '')
  return [...alerts].sort(
    (a, b) =>
      TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) ||
      getValue(a) - getValue(b) ||
      (getAlertKey(a) < getAlertKey(b) ? -1 : 1),
  )
}

/**
 * The default alerts of a calendar for an item. For an all-day one they become whole days before, at
 * the given time, and less than a day becomes the same day.
 */
export function getDefaultAlerts(
  minutesBefore: readonly number[],
  type: ScheduleType,
  allDayTime: string,
): Reminder[] {
  if (type === 'undated') return []
  return sortAlerts(
    uniqueAlerts(
      minutesBefore.map((minutes) =>
        type === 'timed'
          ? createRelativeAlert(minutes)
          : createAllDayAlert(Math.floor(minutes / DAY_MINUTES), allDayTime),
      ),
    ),
  )
}

const fits = (alert: Reminder, type: ScheduleType, repeats: boolean) =>
  (alert.type === 'absolute' && !repeats) ||
  (alert.type === 'relative' && type === 'timed') ||
  (alert.type === 'all_day' && type === 'all-day')

/** The alerts that an item with this schedule can have. One at a fixed time does not repeat. */
export function getFittingAlerts(
  alerts: readonly Reminder[],
  schedule: Schedule,
  repeats: boolean,
): Reminder[] {
  const type = getScheduleType(schedule)
  return alerts.filter((alert) => fits(alert, type, repeats))
}

/** For an item that changes between all-day and a time. Days and minutes become each other. */
export function convertAlerts(
  alerts: readonly Reminder[],
  allDay: boolean,
  allDayTime: string,
): Reminder[] {
  return uniqueAlerts(
    alerts.map((alert) => {
      if (allDay && alert.type === 'relative') {
        return createAllDayAlert(Math.floor((alert.minutes_before ?? 0) / DAY_MINUTES), allDayTime)
      }
      if (!allDay && alert.type === 'all_day') {
        return createRelativeAlert((alert.days_before ?? 0) * DAY_MINUTES)
      }
      return alert
    }),
  )
}

const UNITS = [
  [10080, 'week'],
  [DAY_MINUTES, 'day'],
  [60, 'hour'],
  [1, 'minute'],
] as const

/** "2 hours", "1 day" or "1 hour 30 minutes". A number of days stays days unless it is full weeks. */
function formatDuration(minutes: number): string {
  let rest = minutes
  const parts: string[] = []
  for (const [size, name] of UNITS) {
    if (size === 10080 && rest % size !== 0) continue
    const count = Math.floor(rest / size)
    rest -= count * size
    if (count > 0) parts.push(`${count} ${name}${count === 1 ? '' : 's'}`)
  }
  return parts.join(' ')
}

/** "2 hours before", "1 day before (9:00)" or "Dec 23, 2026 at 9:00". */
export function getAlertLabel(alert: Reminder, kind: Schedule['kind'], timezone: string): string {
  switch (alert.type) {
    case 'relative': {
      const minutes = alert.minutes_before ?? 0
      if (minutes > 0) return `${formatDuration(minutes)} before`
      return kind === 'event' ? 'At time of event' : 'At due time'
    }
    case 'all_day': {
      const days = alert.days_before ?? 0
      const time = formatMinutes(parseClock(alert.at_time ?? '0:00'))
      const day = days === 0 ? 'On the day' : `${formatDuration(days * DAY_MINUTES)} before`
      return `${day} (${time})`
    }
    case 'absolute': {
      const { date, time } = readFixedAlert(alert, timezone)
      return `${formatMediumDate(date)} at ${formatMinutes(parseClock(time))}`
    }
  }
}

const ORDINALS = [
  'Second',
  'Third',
  'Fourth',
  'Fifth',
  'Sixth',
  'Seventh',
  'Eighth',
  'Ninth',
  'Tenth',
] as const

/** "Alert", "Second Alert" and so on. */
export function getAlertTitle(index: number): string {
  const ordinal = ORDINALS[index - 1]
  return ordinal ? `${ordinal} Alert` : 'Alert'
}
