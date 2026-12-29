import { addDays, getLocalDate, toInstant, toLocalMs } from './localTime.ts'
import {
  getOccurrencesByDate,
  getUndatedOccurrence,
  type Occurrence,
  type OccurrenceState,
  type ScheduledItem,
} from './recurrence.ts'

/** The columns of a reminder. Which ones are set depends on the type. */
export interface Reminder {
  type: 'relative' | 'all_day' | 'absolute'
  minutes_before: number | null
  days_before: number | null
  /** Such as "09:00" or "09:00:00", in the timezone of the item. */
  at_time: string | null
  remind_at: string | null
}

export interface Alert {
  occurrence: Occurrence
  fireAt: Date
}

/** The database accepts nothing earlier than 4 weeks before the occurrence. */
const MAX_DAYS_BEFORE = 28

/** When it is due for the occurrence, or null when it does not fit the item. */
export function getFireTime(
  reminder: Reminder,
  { time }: Occurrence,
  { timezone, rrule }: ScheduledItem,
): Date | null {
  switch (reminder.type) {
    case 'relative':
      if (!time || time.allDay || reminder.minutes_before === null) return null
      return new Date(time.start.getTime() - reminder.minutes_before * 60_000)
    case 'all_day': {
      if (!time?.allDay || reminder.days_before === null || reminder.at_time === null) return null
      const [hours = 0, minutes = 0] = reminder.at_time.split(':').map(Number)
      const day = toLocalMs(addDays(time.startDate, -reminder.days_before))
      return toInstant(day + (hours * 60 + minutes) * 60_000, timezone)
    }
    case 'absolute':
      return rrule !== null || reminder.remind_at === null ? null : new Date(reminder.remind_at)
  }
}

/**
 * The alerts that fire in the range, the end not included, sorted by time. Completed, cancelled and
 * deleted ones have none, and reminders that do not fit the schedule are ignored.
 */
export function getAlerts(
  item: ScheduledItem,
  states: readonly OccurrenceState[],
  reminders: readonly Reminder[],
  range: { from: Date; to: Date },
): Alert[] {
  if (reminders.length === 0) return []
  const undated = getUndatedOccurrence(item, states)
  const occurrences: Occurrence[] = undated
    ? [undated]
    : item.rrule === null
      ? // An alert at a fixed time can be far away from the item.
        getOccurrencesByDate(item, states, '0000-01-01', '9999-12-31')
      : getOccurrencesByDate(
          item,
          states,
          addDays(getLocalDate(range.from, item.timezone), -1),
          addDays(getLocalDate(range.to, item.timezone), MAX_DAYS_BEFORE + 1),
        )

  return occurrences
    .filter(({ completedAt }) => completedAt === null)
    .flatMap((occurrence) => {
      // Two reminders can mean the same moment, which is one alert.
      const times = new Set(
        reminders.map((reminder) => getFireTime(reminder, occurrence, item)?.getTime()),
      )
      return [...times]
        .filter((ms) => ms !== undefined)
        .map((ms) => ({ occurrence, fireAt: new Date(ms) }))
    })
    .filter(({ fireAt }) => fireAt >= range.from && fireAt < range.to)
    .sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime())
}
