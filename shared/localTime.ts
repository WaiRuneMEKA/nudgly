import { tzOffset } from '@date-fns/tz'

/** A calendar date without a time or timezone, such as "2026-12-28". */
export type LocalDate = string

/**
 * A local date and time as the milliseconds of the UTC time that reads the same. It is for
 * calculating with local times, never a real moment. See toInstant.
 */
export type LocalMs = number

export const DAY_MS = 86_400_000
const MINUTE_MS = 60_000

/** Whether the text is a date that exists. */
export function isLocalDate(text: string): boolean {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(text) : NaN
  return !Number.isNaN(ms) && toLocalDate(ms) === text
}

/** Midnight of the date. */
export function toLocalMs(date: LocalDate): LocalMs {
  // Text with only a date counts as UTC, in every timezone of the device.
  return Date.parse(date)
}

export function toLocalDate(ms: LocalMs): LocalDate {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return toLocalDate(toLocalMs(date) + days * DAY_MS)
}

export function countDays(from: LocalDate, to: LocalDate): number {
  return (toLocalMs(to) - toLocalMs(from)) / DAY_MS
}

/** items.end_date includes the last day, but calendar libraries expect the day after it. */
export function toExclusiveEnd(lastDate: LocalDate): LocalDate {
  return addDays(lastDate, 1)
}

export function toInclusiveEnd(dayAfter: LocalDate): LocalDate {
  return addDays(dayAfter, -1)
}

function getOffsetMs(ms: number, timezone: string): number {
  const offset = tzOffset(timezone, new Date(ms)) * MINUTE_MS
  if (Number.isNaN(offset)) throw new RangeError('Unknown timezone')
  return offset
}

/** What a clock in the timezone shows at that moment. */
export function getLocalMs(instant: Date, timezone: string): LocalMs {
  return instant.getTime() + getOffsetMs(instant.getTime(), timezone)
}

export function getLocalDate(instant: Date, timezone: string): LocalDate {
  return toLocalDate(getLocalMs(instant, timezone))
}

/**
 * The moment at which a clock in the timezone shows the local time. When the clocks change:
 * - a time that is skipped moves forward by the length of the gap, so 02:30 becomes 03:30
 * - a time that comes twice means the first one
 */
export function toInstant(local: LocalMs, timezone: string): Date {
  const before = getOffsetMs(local - DAY_MS, timezone)
  const after = getOffsetMs(local + DAY_MS, timezone)
  const candidates = [local - before, local - after].sort((a, b) => a - b)
  const match = candidates.find((ms) => ms + getOffsetMs(ms, timezone) === local)
  return new Date(match ?? local - before)
}
