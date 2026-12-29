import { getAlertKey, getAlertLabel } from './alertChoices.ts'
import { getAlerts, getFireTime, type Reminder } from './alerts.ts'
import { addDays, getLocalDate, toInstant, toLocalMs } from './localTime.ts'
import {
  getFirstOccurrence,
  getUndatedOccurrence,
  type OccurrenceState,
  type ScheduledItem,
} from './recurrence.ts'
import { LAST_ITEM_DATE } from './schedule.ts'

const MINUTE_MS = 60_000

/**
 * The alerts that will not be sent for an item that is saved now, because their time has passed for every
 * occurrence. One of the current minute is still sent.
 */
export function getPassedAlerts(
  item: ScheduledItem,
  states: readonly OccurrenceState[],
  reminders: readonly Reminder[],
  now: Date,
): Reminder[] {
  const from = new Date(Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS)
  const today = getLocalDate(from, item.timezone)
  const start = item.start_date ?? (item.start_at && getLocalDate(new Date(item.start_at), item.timezone))
  const first = start && start > today ? start : today
  const getEnd = (days: number) => {
    const date = addDays(first, days)
    return date < LAST_ITEM_DATE ? toInstant(toLocalMs(date), item.timezone) : null
  }
  return reminders.filter((reminder) => {
    // The next one is nearly always close. Every try looks twice as far.
    for (let days = 2; ; days *= 2) {
      const end = getEnd(days)
      const to = end ?? new Date(toLocalMs(addDays(LAST_ITEM_DATE, 3)))
      if (getAlerts(item, states, [reminder], { from, to }).length > 0) return false
      if (!end) return true
    }
  })
}

/** How many of these alerts will still be sent for an item that is saved now. */
export const countComingAlerts = (...args: Parameters<typeof getPassedAlerts>): number =>
  args[2].length - getPassedAlerts(...args).length

function getFirstTime(item: ScheduledItem, reminder: Reminder): number | undefined {
  const first = getUndatedOccurrence(item, []) ?? getFirstOccurrence(item, [])
  return first && getFireTime(reminder, first, item)?.getTime()
}

/**
 * The alerts that come at another time than all of those before, for the first occurrence. The others can
 * have been sent already. Another end of the item moves none.
 */
export function getChangedAlerts(
  before: ScheduledItem & { reminders: readonly Reminder[] },
  item: ScheduledItem,
  reminders: readonly Reminder[],
): Reminder[] {
  const times = new Set(before.reminders.map((reminder) => getFirstTime(before, reminder)))
  return reminders.filter((reminder) => !times.has(getFirstTime(item, reminder)))
}

/** "1 day before", or "the alert at time of event" where the label alone is no name. */
function getName(alert: Reminder, kind: ScheduledItem['kind'], timezone: string): string {
  const label = getAlertLabel(alert, kind, timezone)
  return /^(At|On) /.test(label) ? `the alert ${label[0]?.toLowerCase()}${label.slice(1)}` : label
}

const LIST = new Intl.ListFormat('en-US')

/** Says that these alerts will not be sent, or null without any. */
export function describePassedAlerts(
  alerts: readonly Reminder[],
  kind: ScheduledItem['kind'],
  timezone: string,
): string | null {
  if (alerts.length === 0) return null
  // While someone chooses, two alerts can be the same for a moment.
  const names = [
    ...new Map(alerts.map((alert) => [getAlertKey(alert), getName(alert, kind, timezone)])).values(),
  ]
  const text = LIST.format(names)
  return `${text[0]?.toUpperCase()}${text.slice(1)} ${
    names.length === 1
      ? 'has already passed, so it will not be sent.'
      : 'have already passed, so they will not be sent.'
  }`
}
