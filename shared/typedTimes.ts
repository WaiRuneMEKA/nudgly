import { formatClock, getMinutes, getYear, parseClock } from './dateNames.ts'
import { isLocalDate, toLocalDate, toLocalMs, type LocalDate } from './localTime.ts'
import { isCalendarDate } from './monthGrid.ts'

const MINUTE_MS = 60_000

/** The digits of a Thai keyboard mean the same. */
const toDigits = (text: string) =>
  text.replace(/[๐-๙]/g, (digit) => String(digit.charCodeAt(0) - 0x0e50))

/**
 * A time that someone typed, as "09:30", or null when it is none. It takes "9", "930", "0930", "9:30",
 * "9.30" and "9:30 pm". One digit after the hour, as in "14.5", could mean two things and is refused.
 */
export function parseTypedTime(text: string): string | null {
  const match = /^(\d{1,2})(?:[:.]?(\d{2}))?\s*(?:([ap])\.?m?\.?)?$/i.exec(toDigits(text.trim()))
  if (!match) return null
  const [, hourText, minuteText = '0', half] = match
  let hour = Number(hourText)
  const minute = Number(minuteText)
  if (half !== undefined) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (half.toLowerCase() === 'p' ? 12 : 0)
  }
  return hour > 23 || minute > 59 ? null : formatClock(hour * 60 + minute)
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function getMonthNumber(name: string): number {
  const index = MONTHS.indexOf(name.slice(0, 3))
  return index + 1
}

function getFullYear(text: string | undefined, current: LocalDate): string {
  if (text === undefined) return getYear(current)
  return text.length === 2 ? `20${text}` : text
}

/**
 * A date that someone typed, or null when it is none. Without a year, it is in the year of the current
 * one. In numbers the month comes first, as in the rest of the app, unless only the day can.
 */
export function parseTypedDate(text: string, current: LocalDate): LocalDate | null {
  const clean = toDigits(text.trim()).toLowerCase()
  const build = (year: string, month: number, day: number) => {
    const pad = (value: number) => String(value).padStart(2, '0')
    const date = `${year}-${pad(month)}-${pad(day)}`
    return isLocalDate(date) && isCalendarDate(date) ? date : null
  }

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(clean)
  if (iso) return build(iso[1] ?? '', Number(iso[2]), Number(iso[3]))

  const numbers = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?$/.exec(clean)
  if (numbers) {
    const [first, second] = [Number(numbers[1]), Number(numbers[2])]
    const year = getFullYear(numbers[3], current)
    return first > 12 ? build(year, second, first) : build(year, first, second)
  }

  const monthFirst = /^([a-z]{3,9})\.?\s*(\d{1,2})(?:(?:\s*,\s*|\s+)(\d{4}))?$/.exec(clean)
  if (monthFirst) {
    const [, name = '', day, year] = monthFirst
    return build(getFullYear(year, current), getMonthNumber(name), Number(day))
  }
  const dayFirst = /^(\d{1,2})\s*([a-z]{3,9})\.?(?:(?:\s*,\s*|\s+)(\d{4}))?$/.exec(clean)
  if (dayFirst) {
    const [, day, name = '', year] = dayFirst
    return build(getFullYear(year, current), getMonthNumber(name), Number(day))
  }
  return null
}

/** The next or the previous full step on the clock, which can be on another day. */
export function stepDateTime(
  { date, time }: { date: LocalDate; time: string },
  direction: 1 | -1,
  stepMinutes: number,
): { date: LocalDate; time: string } {
  const steps = parseClock(time) / stepMinutes
  const next = direction === 1 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1
  const local = toLocalMs(date) + next * stepMinutes * MINUTE_MS
  return { date: toLocalDate(local), time: formatClock(getMinutes(local)) }
}
