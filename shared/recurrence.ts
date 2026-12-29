import * as rruleModule from 'rrule'
import {
  addDays,
  countDays,
  DAY_MS,
  getLocalDate,
  getLocalMs,
  getWeekday,
  toInstant,
  toLocalDate,
  toLocalMs,
  type LocalDate,
} from './localTime.ts'
import { parseRepeatRule, WEEKDAY_CODES, type RepeatRule } from './repeatRule.ts'

// Bundlers load the ES module of the package, which has named exports. Deno and Node.js load the
// CommonJS one, where everything is inside the default export.
const loaded = rruleModule as object as { default?: object }
const { RRule } = (loaded.default ?? loaded) as typeof rruleModule

/** The columns of an item that decide when it takes place. */
export interface ScheduledItem {
  kind: 'task' | 'event'
  all_day: boolean
  start_at: string | null
  end_at: string | null
  start_date: LocalDate | null
  /** Includes the last day. */
  end_date: LocalDate | null
  timezone: string
  rrule: string | null
  deleted_at: string | null
}

export interface OccurrenceState {
  occurrence_key: string
  completed_at: string | null
  is_cancelled: boolean
}

export type OccurrenceTime =
  /** endDate includes the last day. A task has only a start, which is when it is due. */
  | { allDay: true; startDate: LocalDate; endDate: LocalDate }
  | { allDay: false; start: Date; end: Date | null }

export interface Occurrence {
  /** "single", or the original date of the occurrence in the timezone of the item. */
  key: string
  /** Null for a task without a date. */
  time: OccurrenceTime | null
  completedAt: string | null
}

export type DatedOccurrence = Occurrence & { time: OccurrenceTime }

export const SINGLE_KEY = 'single'
/** Of every item, as in the database */
const LAST_DATE = '2199-12-31'

function toOccurrence<Time>(
  item: ScheduledItem,
  key: string,
  time: Time,
  states: ReadonlyMap<string, OccurrenceState>,
) {
  const completedAt = item.kind === 'task' ? (states.get(key)?.completed_at ?? null) : null
  return { key, time, completedAt }
}

/**
 * The dates of a series from one date to another, both included. The work depends on the length of
 * that range and not on the age of the series, because the search starts close to the range.
 */
function getDates(
  rule: RepeatRule,
  firstDate: LocalDate,
  from: LocalDate,
  to: LocalDate,
): LocalDate[] {
  const last = rule.until !== null && rule.until < to ? rule.until : to
  const start = from > firstDate ? from : firstDate
  if (last < start) return []

  const first = toLocalMs(firstDate)
  const [, month = 0, day = 0] = firstDate.split('-').map(Number)
  let searchStart = toLocalMs(start)
  let options: Partial<ConstructorParameters<typeof RRule>[0]>
  switch (rule.frequency) {
    case 'daily':
      options = { freq: RRule.DAILY }
      break
    case 'weekly': {
      // Every second week counts from the first week, so only whole periods can be skipped.
      const period = 7 * DAY_MS * rule.interval
      const wkst = WEEKDAY_CODES.indexOf(rule.weekStart ?? 'SU')
      // Monday is 0 in the list of codes, and 1 for getWeekday().
      const firstWeek = first - ((getWeekday(firstDate) + 6 - wkst) % 7) * DAY_MS
      searchStart = firstWeek + Math.floor((searchStart - firstWeek) / period) * period
      options = {
        freq: RRule.WEEKLY,
        interval: rule.interval,
        wkst,
        byweekday: rule.weekdays.map((code) => WEEKDAY_CODES.indexOf(code)),
      }
      break
    }
    // Months without that day are skipped, and so is 29 February in most years.
    case 'monthly':
      searchStart = toLocalMs(`${start.slice(0, 7)}-01`)
      options = { freq: RRule.MONTHLY, bymonthday: day }
      break
    case 'yearly':
      searchStart = toLocalMs(`${start.slice(0, 4)}-01-01`)
      options = { freq: RRule.YEARLY, bymonth: month, bymonthday: day }
      break
  }
  return new RRule(
    { ...options, dtstart: new Date(Math.max(first, searchStart)), until: new Date(toLocalMs(last)) },
    true, // no cache
  )
    .all()
    .map((date) => toLocalDate(date.getTime()))
    .filter((date) => date >= start)
}

/** Turns the date of an occurrence into its time, or returns null for a task without a date. */
function createTimer(item: ScheduledItem): { firstDate: LocalDate; getTime: (date: LocalDate) => OccurrenceTime } | null {
  const { start_at, end_at, start_date, end_date, timezone } = item
  if (item.all_day) {
    if (start_date === null || end_date === null) return null
    const extraDays = countDays(start_date, end_date)
    return {
      firstDate: start_date,
      getTime: (date) => ({ allDay: true, startDate: date, endDate: addDays(date, extraDays) }),
    }
  }

  if (start_at === null) return null
  const firstStart = new Date(start_at)
  const firstLocal = getLocalMs(firstStart, timezone)
  const firstDate = toLocalDate(firstLocal)
  const timeOfDay = firstLocal - toLocalMs(firstDate)
  const duration = end_at === null ? null : new Date(end_at).getTime() - firstStart.getTime()
  return {
    firstDate,
    getTime(date) {
      // The first start is exact, also when its local time comes twice.
      const start = date === firstDate ? firstStart : toInstant(toLocalMs(date) + timeOfDay, timezone)
      const end = duration === null ? null : new Date(start.getTime() + duration)
      return { allDay: false, start, end }
    },
  }
}

/**
 * The occurrences whose original date, in the timezone of the item, is in the range. Both dates are
 * included. Cancelled occurrences, deleted items and tasks without a date are left out.
 */
export function getOccurrencesByDate(
  item: ScheduledItem,
  states: readonly OccurrenceState[],
  from: LocalDate,
  to: LocalDate,
): DatedOccurrence[] {
  const timer = item.deleted_at === null ? createTimer(item) : null
  if (!timer) return []

  const stateByKey = new Map(states.map((state) => [state.occurrence_key, state]))
  const { firstDate, getTime } = timer
  if (item.rrule === null) {
    const isInside = firstDate >= from && firstDate <= to
    if (!isInside || stateByKey.get(SINGLE_KEY)?.is_cancelled) return []
    return [toOccurrence(item, SINGLE_KEY, getTime(firstDate), stateByKey)]
  }

  const rule = parseRepeatRule(item.rrule)
  if (!rule) throw new RangeError('Unknown repeat rule')
  return getDates(rule, firstDate, from, to)
    .filter((date) => !stateByKey.get(date)?.is_cancelled)
    .map((date) => toOccurrence(item, date, getTime(date), stateByKey))
}

/**
 * The first occurrence that is not cancelled, or undefined when nothing is left. A task without a date
 * has none, see getUndatedOccurrence.
 */
export function getFirstOccurrence(
  item: ScheduledItem,
  states: readonly OccurrenceState[],
): DatedOccurrence | undefined {
  const first = createTimer(item)?.firstDate
  if (first === undefined) return undefined
  // It nearly always is the first date. Every try looks twice as far, up to the last date of an item.
  for (let days = 0; ; days = days * 2 + 1) {
    const end = addDays(first, Math.min(days, countDays(first, LAST_DATE)))
    const [occurrence] = getOccurrencesByDate(item, states, first, end)
    if (occurrence || end >= LAST_DATE) return occurrence
  }
}

/** A task without a date has one occurrence, which no range contains. */
export function getUndatedOccurrence(
  item: ScheduledItem,
  states: readonly OccurrenceState[],
): Occurrence | null {
  if (item.deleted_at !== null || createTimer(item)) return null
  return toOccurrence(
    item,
    SINGLE_KEY,
    null,
    new Map(states.map((state) => [state.occurrence_key, state])),
  )
}

export interface VisibleDays {
  from: LocalDate
  /** Included. */
  to: LocalDate
  /** Where the screen is, which can differ from the timezone of an item. */
  timezone: string
}

/** Roughly when an item takes place, in milliseconds. A task without a date never does. */
export interface Reach {
  start: number
  end: number
}

export function getReach(item: ScheduledItem): Reach {
  const start = item.start_date ?? item.start_at
  if (start === null) return { start: Infinity, end: Infinity }
  const end = item.end_date ?? item.end_at ?? start
  return { start: Date.parse(start), end: item.rrule === null ? Date.parse(end) : Infinity }
}

/**
 * Whether an item clearly lies outside these days. Most items do, and calculating with timezones takes
 * much longer than this. No timezone is more than a day away from UTC.
 */
export function createFarCheck({ from, to }: Pick<VisibleDays, 'from' | 'to'>) {
  const first = toLocalMs(from) - 2 * DAY_MS
  const last = toLocalMs(to) + 3 * DAY_MS
  return ({ start, end }: Reach) => start > last || end < first
}

/** The occurrences that a calendar shows on these days, also when they start before or end after. */
export function getOccurrences(
  item: ScheduledItem,
  states: readonly OccurrenceState[],
  days: VisibleDays,
): DatedOccurrence[] {
  if (createFarCheck(days)(getReach(item))) return []
  const { from, to, timezone } = days
  if (item.all_day) {
    const extraDays =
      item.start_date === null || item.end_date === null
        ? 0
        : countDays(item.start_date, item.end_date)
    return getOccurrencesByDate(item, states, addDays(from, -extraDays), to)
  }

  const rangeStart = toInstant(toLocalMs(from), timezone)
  const rangeEnd = toInstant(toLocalMs(addDays(to, 1)), timezone)
  const duration =
    item.start_at === null || item.end_at === null
      ? 0
      : new Date(item.end_at).getTime() - new Date(item.start_at).getTime()
  // One more day on both sides, because a skipped local time can move a start to another date.
  return getOccurrencesByDate(
    item,
    states,
    addDays(getLocalDate(new Date(rangeStart.getTime() - duration), item.timezone), -1),
    addDays(getLocalDate(rangeEnd, item.timezone), 1),
  ).filter(({ time }) => {
    if (time.allDay || time.start >= rangeEnd) return false
    return time.end === null ? time.start >= rangeStart : time.end > rangeStart
  })
}
