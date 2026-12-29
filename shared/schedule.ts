import { formatClock, getMinutes, parseClock } from './dateNames.ts'
import {
  addDays,
  countDays,
  getLocalDate,
  getLocalMs,
  toInstant,
  toLocalDate,
  toLocalMs,
  type LocalDate,
  type LocalMs,
} from './localTime.ts'
import type { Occurrence, ScheduledItem } from './recurrence.ts'

const HOUR_MS = 3_600_000
/** The database accepts one day more on both sides. A day is lost when the timezone differs. */
export const FIRST_ITEM_DATE = '1900-01-03'
export const LAST_ITEM_DATE = '2199-12-28'

/**
 * The dates and times of a form, as a clock in the timezone of the device shows them. Values that do
 * not apply now stay here, so that switching to all-day and back changes nothing.
 */
export interface Schedule {
  kind: 'task' | 'event'
  /** Only a task can be without a date. */
  hasDate: boolean
  allDay: boolean
  /** For a task, the day when it is due. */
  startDate: LocalDate
  /** Such as "09:00" */
  startTime: string
  /** Includes the last day. */
  endDate: LocalDate
  /** While allDay is on, "24:00" remembers an event until midnight. It ends with endDate then. */
  endTime: string
}

/** The item that a schedule was read from. Its times are exact, but a clock shows only minutes. */
export interface Original {
  schedule: Schedule
  item: ScheduledItem
}

/** What decides which alerts an item can have. */
export type ScheduleType = 'timed' | 'all-day' | 'undated'

export function getScheduleType({ kind, hasDate, allDay }: Schedule): ScheduleType {
  if (kind === 'task' && !hasDate) return 'undated'
  return allDay ? 'all-day' : 'timed'
}

const toLocal = (date: LocalDate, time: string): LocalMs =>
  toLocalMs(date) + parseClock(time) * 60_000

const toDateAndTime = (local: LocalMs) => ({
  date: toLocalDate(local),
  time: formatClock(getMinutes(local)),
})

function withEnd(schedule: Schedule, end: LocalMs): Schedule {
  const { date, time } = toDateAndTime(end)
  return { ...schedule, endDate: date, endTime: time }
}

/** One hour from the next full hour on. Close to midnight, only today moves to the next day. */
export function createSchedule(
  kind: Schedule['kind'],
  day: LocalDate,
  now: Date,
  timezone: string,
): Schedule {
  const local = getLocalMs(now, timezone)
  const today = toLocalDate(local)
  const minutes = (Math.floor(getMinutes(local) / 60) + 1) * 60
  const start = toLocalMs(day) + (day === today ? minutes : Math.min(minutes, 23 * 60)) * 60_000
  const { date, time } = toDateAndTime(start)
  return withEnd(
    {
      kind,
      hasDate: true,
      allDay: false,
      startDate: date,
      startTime: time,
      endDate: '',
      endTime: '',
    },
    start + HOUR_MS,
  )
}

/** Values that the item does not have come from a new schedule. */
export function readSchedule(item: ScheduledItem, now: Date, timezone: string): Schedule {
  const { kind, start_date, end_date } = item
  const today = getLocalDate(now, timezone)
  if (item.all_day && start_date !== null && end_date !== null) {
    return {
      ...createSchedule(kind, today, now, timezone),
      allDay: true,
      startDate: start_date,
      endDate: end_date,
      ...toHours(now, timezone),
    }
  }
  if (item.start_at === null) {
    return { ...createSchedule(kind, today, now, timezone), hasDate: false }
  }
  const start = getLocalMs(new Date(item.start_at), timezone)
  const end = item.end_at === null ? start + HOUR_MS : getLocalMs(new Date(item.end_at), timezone)
  const { date, time } = toDateAndTime(start)
  return withEnd(
    {
      kind,
      hasDate: true,
      allDay: false,
      startDate: date,
      startTime: time,
      endDate: '',
      endTime: '',
    },
    end,
  )
}

/** Times for an all-day item that gets a time later. They must lie in the same day. */
function toHours(now: Date, timezone: string) {
  const hour = Math.min(getMinutes(getLocalMs(now, timezone)) / 60 + 1, 22)
  return {
    startTime: formatClock(Math.floor(hour) * 60),
    endTime: formatClock(Math.floor(hour + 1) * 60),
  }
}

/** The end moves by the same amount. */
export function moveStart(
  schedule: Schedule,
  change: Partial<Pick<Schedule, 'startDate' | 'startTime'>>,
): Schedule {
  const next = { ...schedule, ...change }
  if (schedule.allDay) {
    const days = countDays(schedule.startDate, next.startDate)
    return { ...next, endDate: addDays(schedule.endDate, days) }
  }
  const distance =
    toLocal(next.startDate, next.startTime) - toLocal(schedule.startDate, schedule.startTime)
  return withEnd(next, toLocal(schedule.endDate, schedule.endTime) + distance)
}

/** Going to all-day and back without another change returns the same schedule. */
export function setAllDay(schedule: Schedule, allDay: boolean, original?: Schedule): Schedule {
  const next = { ...schedule, allDay }
  const { startDate, startTime, endDate, endTime } = next
  if (allDay) {
    // An event until midnight does not reach the next day.
    return endTime === '00:00' && endDate > startDate
      ? { ...next, endDate: addDays(endDate, -1), endTime: '24:00' }
      : next
  }
  const start = toLocal(startDate, startTime)
  const end = toLocal(endDate, endTime)
  const timed = withEnd(next, end)
  // An exact end can come after its start although a clock does not show that. See Original.
  if (end > start || (original && isSameSchedule(timed, original))) return timed
  return withEnd(next, start + HOUR_MS)
}

/** The columns of an item. */
export type ScheduleColumns = Pick<
  ScheduledItem,
  'all_day' | 'start_at' | 'end_at' | 'start_date' | 'end_date' | 'timezone'
>

/**
 * One occurrence of a series as an item of its own, still with the rule. Editing starts from it. The first
 * one is exactly the item, and so is an item that does not repeat.
 */
export function getOccurrenceItem<Item extends ScheduledItem>(item: Item, { time }: Occurrence): Item {
  if (item.rrule === null || time === null) return item
  if (time.allDay) return { ...item, start_date: time.startDate, end_date: time.endDate }
  if (item.start_at !== null && Date.parse(item.start_at) === time.start.getTime()) return item
  return { ...item, start_at: time.start.toISOString(), end_at: time.end?.toISOString() ?? null }
}

/**
 * Fits the item to the timezone, which should be the one of the device. What did not change since the
 * original goes back exactly as it was, also a time that comes twice when the clocks go back.
 */
export function toScheduleColumns(
  schedule: Schedule,
  timezone: string,
  original?: Original,
): ScheduleColumns {
  const { kind, startDate, startTime, endDate, endTime } = schedule
  const columns: ScheduleColumns = {
    all_day: false,
    start_at: null,
    end_at: null,
    start_date: null,
    end_date: null,
    timezone,
  }
  if (original && isSameSchedule(schedule, original.schedule)) {
    const { all_day, start_at, end_at, start_date, end_date } = original.item
    return { all_day, start_at, end_at, start_date, end_date, timezone: original.item.timezone }
  }
  switch (getScheduleType(schedule)) {
    case 'undated':
      return columns
    case 'all-day':
      return {
        ...columns,
        all_day: true,
        start_date: startDate,
        end_date: kind === 'task' ? startDate : endDate,
      }
    case 'timed': {
      const before = original?.schedule
      const isSameStart = before?.startDate === startDate && before.startTime === startTime
      const isSameEnd = before?.endDate === endDate && before.endTime === endTime
      const start =
        (isSameStart ? original?.item.start_at : null) ??
        toInstant(toLocal(startDate, startTime), timezone).toISOString()
      if (kind === 'task') return { ...columns, start_at: start }
      const sameEnd = isSameEnd ? original?.item.end_at : null
      if (sameEnd) return { ...columns, start_at: start, end_at: sameEnd }
      const startMs = Date.parse(start)
      let end = toInstant(toLocal(endDate, endTime), timezone).getTime()
      // The clock shows a later time, so the second one is meant of a time that comes twice.
      const length = toLocal(endDate, endTime) - getLocalMs(new Date(startMs), timezone)
      if (end <= startMs && length > 0) end = startMs + length
      return { ...columns, start_at: start, end_at: new Date(end).toISOString() }
    }
  }
}

/** Whether the end comes after the start. An all-day event can also end on its first day. */
export function hasValidEnd(schedule: Schedule, timezone: string, original?: Original): boolean {
  if (schedule.kind === 'task') return true
  const { start_at, end_at, start_date, end_date } = toScheduleColumns(schedule, timezone, original)
  if (start_at !== null && end_at !== null) return Date.parse(end_at) > Date.parse(start_at)
  return start_date !== null && end_date !== null && end_date >= start_date
}

export function isInItemRange({ startDate, endDate }: Schedule): boolean {
  return startDate >= FIRST_ITEM_DATE && startDate <= LAST_ITEM_DATE && endDate <= LAST_ITEM_DATE
}

/** Whether both mean the same, whatever values do not apply. */
export function isSameSchedule(a: Schedule, b: Schedule): boolean {
  const columnsA = toScheduleColumns(a, 'UTC')
  const columnsB = toScheduleColumns(b, 'UTC')
  return (
    a.kind === b.kind &&
    (Object.keys(columnsA) as (keyof ScheduleColumns)[]).every(
      (name) => columnsA[name] === columnsB[name],
    )
  )
}
