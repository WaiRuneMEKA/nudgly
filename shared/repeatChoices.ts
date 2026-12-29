import { formatShortDate } from './dateNames.ts'
import { addDays, countDays, getLocalDate, getWeekday, type LocalDate } from './localTime.ts'
import type { ScheduledItem } from './recurrence.ts'
import {
  buildRepeatRule,
  getRepeatPattern,
  parseRepeatRule,
  WEEKDAY_CODES,
  type RepeatRule,
  type WeekdayCode,
} from './repeatRule.ts'
import { LAST_ITEM_DATE } from './schedule.ts'
import { WEEKDAYS, type Weekday } from './weekdays.ts'

export const REPEAT_CHOICES = [
  { value: 'never', label: 'Never' },
  { value: 'daily', label: 'Every Day' },
  { value: 'weekly', label: 'Every Week' },
  { value: 'biweekly', label: 'Every 2 Weeks' },
  { value: 'monthly', label: 'Every Month' },
  { value: 'yearly', label: 'Every Year' },
] as const
export const REPEAT_END_CHOICES = [
  { value: 'never', label: 'Never' },
  { value: 'date', label: 'On Date' },
] as const
export type RepeatChoice = (typeof REPEAT_CHOICES)[number]['value']

/** What a form holds about repeating. The dates and weekdays are those of the device, as in Schedule. */
export interface Repeat {
  choice: RepeatChoice
  /** In the order of WEEKDAY_CODES, with the one of the start. Empty when it does not repeat weekly. */
  weekdays: readonly WeekdayCode[]
  /**
   * Where the weeks of Every 2 Weeks start. Left out for Sunday, where they start until the series moves
   * to other weekdays.
   */
  weekStart?: WeekdayCode
  /** The last date on which it may repeat. Null means forever. */
  until: LocalDate | null
  /** The end that was chosen, while a later start pushes it along. It comes back with the start. */
  chosenUntil?: LocalDate
}

export const NO_REPEAT: Repeat = { choice: 'never', weekdays: [], until: null }

const mod7 = (days: number) => ((days % 7) + 7) % 7
const getCode = (index: number) => WEEKDAY_CODES[mod7(index)] ?? 'MO'
const getWeekdayCode = (date: LocalDate) => getCode(getWeekday(date) - 1)

/** The weekdays to choose from, from Sunday to Saturday. */
export const REPEAT_WEEKDAYS: readonly (Weekday & { code: WeekdayCode })[] = WEEKDAYS.map(
  (day, index) => ({ ...day, code: getCode(index - 1) }),
)

export const isWeekly = ({ choice }: Pick<Repeat, 'choice'>) =>
  choice === 'weekly' || choice === 'biweekly'

const inOrder = (codes: readonly WeekdayCode[]) =>
  WEEKDAY_CODES.filter((code) => codes.includes(code))

const shiftCode = (code: WeekdayCode, days: number) => getCode(WEEKDAY_CODES.indexOf(code) + days)

/** The weekdays some days later, with their weeks, so that those of one week stay together. */
function shiftWeekdays({ weekStart = 'SU', ...repeat }: Repeat, days: number): Repeat {
  const weekdays = inOrder(repeat.weekdays.map((code) => shiftCode(code, days)))
  // A single weekday is the same in all weeks, so what is chosen next starts with Sunday again.
  const start =
    repeat.choice === 'biweekly' && weekdays.length > 1 ? shiftCode(weekStart, days) : 'SU'
  return { ...repeat, weekdays, ...(start !== 'SU' && { weekStart: start }) }
}

/** All of it some days later, for a clock that shows another date. */
const shiftRepeat = (repeat: Repeat, days: number): Repeat =>
  days === 0
    ? repeat
    : {
        ...shiftWeekdays(repeat, days),
        until: repeat.until === null ? null : addDays(repeat.until, days),
      }

/** Whether weeks from Sunday give the same dates to a series with this start. */
function hasSundayWeeks({ weekdays, weekStart = 'SU' }: Repeat, startDate: LocalDate): boolean {
  const start = getWeekdayCode(startDate)
  const getPlace = (code: WeekdayCode, first: WeekdayCode) =>
    mod7(WEEKDAY_CODES.indexOf(code) - WEEKDAY_CODES.indexOf(first))
  // Those before the start in its week come in the next week of the series.
  const isBefore = (code: WeekdayCode, first: WeekdayCode) =>
    getPlace(code, first) < getPlace(start, first)
  return weekdays.every((code) => isBefore(code, weekStart) === isBefore(code, 'SU'))
}

/* What the user does */

export function chooseRepeat(repeat: Repeat, choice: RepeatChoice, startDate: LocalDate): Repeat {
  if (choice === 'never') return NO_REPEAT
  if (choice === repeat.choice) return repeat
  // Every 2 Weeks starts with Sunday when it is chosen again.
  const next = { ...repeat, choice }
  delete next.weekStart
  if (!isWeekly({ choice })) return { ...next, weekdays: [] }
  return isWeekly(repeat) ? next : { ...next, weekdays: [getWeekdayCode(startDate)] }
}

/** The first occurrence is the start of the item, so its weekday always stays. */
export const isStartWeekday = (code: WeekdayCode, startDate: LocalDate) =>
  code === getWeekdayCode(startDate)

export function toggleWeekday(repeat: Repeat, code: WeekdayCode, startDate: LocalDate): Repeat {
  if (!isWeekly(repeat) || isStartWeekday(code, startDate)) return repeat
  const { weekdays } = repeat
  return {
    ...repeat,
    weekdays: weekdays.includes(code)
      ? weekdays.filter((other) => other !== code)
      : inOrder([...weekdays, code]),
  }
}

const DEFAULT_DAYS: Readonly<Record<RepeatChoice, number>> = {
  never: 0,
  daily: 7,
  weekly: 28,
  biweekly: 56,
  monthly: 365,
  yearly: 5 * 365,
}

/** Never ends, or on a date that leaves several occurrences until the user chooses another one. */
export function setRepeatEnd(repeat: Repeat, hasEnd: boolean, startDate: LocalDate): Repeat {
  if (repeat.choice === 'never' || !hasEnd) return setRepeatUntil(repeat, null)
  if (repeat.until !== null) return repeat
  const until = addDays(startDate, DEFAULT_DAYS[repeat.choice])
  return setRepeatUntil(repeat, until > LAST_ITEM_DATE ? LAST_ITEM_DATE : until)
}

/** The end that the user chooses. A start that moves later pushes it along, see moveRepeat(). */
export function setRepeatUntil(repeat: Repeat, until: LocalDate | null): Repeat {
  const next = { ...repeat, until }
  delete next.chosenUntil
  return next
}

/**
 * For a start that moves to another date. All weekdays move by the same number of days, so that every
 * occurrence moves alike. The end stays, but is never before the start. When it was, it comes back as soon
 * as the start allows it.
 */
export function moveRepeat(repeat: Repeat, from: LocalDate, to: LocalDate): Repeat {
  if (repeat.choice === 'never' || from === to) return repeat
  const chosen = repeat.chosenUntil ?? repeat.until
  const moved = setRepeatUntil(shiftWeekdays(repeat, countDays(from, to)), chosen)
  return chosen !== null && chosen < to ? { ...moved, until: to, chosenUntil: chosen } : moved
}

export const isSameRepeat = (a: Repeat, b: Repeat) =>
  a.choice === b.choice &&
  a.until === b.until &&
  a.weekdays.join() === b.weekdays.join() &&
  // It means nothing for a single weekday.
  (a.weekdays.length < 2 || (a.weekStart ?? 'SU') === (b.weekStart ?? 'SU'))

/** Whether the end is not before the start, and a date that can be stored. */
export const hasValidRepeatEnd = ({ choice, until }: Repeat, startDate: LocalDate) =>
  choice === 'never' || until === null || (until >= startDate && until <= LAST_ITEM_DATE)

/* Texts */

/** "Months without day 31 are skipped.", or null when there is nothing to say. */
export function getSkippedNote(choice: RepeatChoice, startDate: LocalDate): string | null {
  const day = Number(startDate.slice(8))
  if (choice === 'monthly' && day > 28) return `Months without day ${day} are skipped.`
  if (choice === 'yearly' && startDate.endsWith('-02-29')) {
    return 'Years without February 29 are skipped.'
  }
  return null
}

const FREQUENCIES: Readonly<Record<RepeatChoice, string>> = {
  never: 'never',
  daily: 'every day',
  weekly: 'every week',
  biweekly: 'every 2 weeks',
  monthly: 'every month',
  yearly: 'every year',
}

/** "every week on Mon and Wed until Thu, Dec 31, 2026". A single weekday is the one of the start. */
export function describeRepeat({ choice, weekdays, until }: Repeat): string {
  const names = REPEAT_WEEKDAYS.filter(({ code }) => weekdays.includes(code)).map(
    ({ short }) => short,
  )
  const days =
    names.length > 1 ? ` on ${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}` : ''
  return `${FREQUENCIES[choice]}${days}${until === null ? '' : ` until ${formatShortDate(until)}`}`
}

/* Stored rules */

function toRepeat(rule: RepeatRule): Repeat {
  if (rule.frequency !== 'weekly') return { choice: rule.frequency, weekdays: [], until: rule.until }
  const { interval, weekdays, weekStart, until } = rule
  const choice = interval === 2 ? 'biweekly' : 'weekly'
  return { choice, weekdays, ...(weekStart && { weekStart }), until }
}

function toRule(repeat: Repeat, startDate: LocalDate): string | null {
  const { choice, weekdays, weekStart, until } = repeat
  switch (choice) {
    case 'never':
      return null
    case 'weekly':
    case 'biweekly':
      return buildRepeatRule({
        frequency: 'weekly',
        interval: choice === 'biweekly' ? 2 : 1,
        weekdays,
        ...(weekStart && !hasSundayWeeks(repeat, startDate) && { weekStart }),
        until,
      })
    default:
      return buildRepeatRule({ frequency: choice, until })
  }
}

/**
 * A stored rule as the device shows it. It counts in the timezone of the item, so it moves by the days
 * between the date of the start there and on the device. Null for a rule that is not known.
 */
export function readRepeatRule(rrule: string, days = 0): Repeat | null {
  const rule = parseRepeatRule(rrule)
  return rule && shiftRepeat(toRepeat(rule), days)
}

type Start = Pick<ScheduledItem, 'start_at' | 'start_date' | 'timezone'>

/** The date of the start in the timezone of the item, or null for a task without a date. */
export const getStartDate = ({ start_at, start_date, timezone }: Start): LocalDate | null =>
  start_date ?? (start_at === null ? null : getLocalDate(new Date(start_at), timezone))

/** What a form holds for an item that starts on this date of the device. */
export function readRepeat(item: Start & Pick<ScheduledItem, 'rrule'>, startDate: LocalDate): Repeat {
  const first = getStartDate(item)
  if (item.rrule === null || first === null) return NO_REPEAT
  const repeat = readRepeatRule(item.rrule, countDays(first, startDate))
  if (!repeat) throw new RangeError('Unknown repeat rule')
  return repeat
}

/** The rule for an item with this start, which is on startDate for the device. */
export function toStoredRule(repeat: Repeat, item: Start, startDate: LocalDate): string | null {
  const first = getStartDate(item)
  return first === null ? null : toRule(shiftRepeat(repeat, countDays(startDate, first)), first)
}

/**
 * The rule of a series after an occurrence was dragged. The item is the one of getOccurrenceItem(), and the
 * timezone is the one of the device, which decides whether the start is after the end.
 */
export function moveRepeatRule(
  item: Start & Pick<ScheduledItem, 'rrule'>,
  moved: Start,
  timezone: string,
): string | null {
  const from = getStartDate({ ...item, timezone })
  const to = getStartDate({ ...moved, timezone })
  if (from === null || to === null) return null
  return toStoredRule(moveRepeat(readRepeat(item, from), from, to), moved, to)
}

/**
 * Whether all occurrences of a series have moved by the same number of days, when the one of a date has
 * moved to another date and the series has got another rule. The end does not matter.
 */
export function hasMovedAlike(
  before: string,
  after: string | null,
  from: LocalDate,
  to: LocalDate,
): boolean {
  if (after === null) return false
  const pattern = getRepeatPattern(after)
  if (from === to && pattern === getRepeatPattern(before)) return true
  const repeat = readRepeatRule(before)
  const moved = repeat && toRule(moveRepeat(repeat, from, to), to)
  return moved !== null && getRepeatPattern(moved) === pattern
}
