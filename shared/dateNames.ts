import { toLocalDate, toLocalMs, type LocalDate, type LocalMs } from './localTime.ts'

const MINUTE_MS = 60_000

/** Always English and the Gregorian calendar, whatever the device is set to. */
function createFormat(options: Intl.DateTimeFormatOptions): (date: LocalDate) => string {
  const format = new Intl.DateTimeFormat('en-US', {
    calendar: 'gregory',
    ...options,
    timeZone: 'UTC',
  })
  return (date) => format.format(toLocalMs(date))
}

/** "December" */
export const formatMonth = createFormat({ month: 'long' })
/** "Dec" */
export const formatShortMonth = createFormat({ month: 'short' })
/** "December 2026" */
export const formatMonthAndYear = createFormat({
  month: 'long',
  year: 'numeric',
})
/** "Wednesday, December 23, 2026", for screen readers. */
export const formatFullDate = createFormat({ dateStyle: 'full' })

/** "Dec 24, 2026" */
export const formatMediumDate = createFormat({ dateStyle: 'medium' })
/** "Monday, Dec 14, 2026" */
export const formatLongDate = createFormat({
  weekday: 'long',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
/** "Mon, Dec 14, 2026" */
export const formatShortDate = createFormat({
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

/** "Wednesday" */
export const formatWeekday = createFormat({ weekday: 'long' })
/** "Wed" */
export const formatShortWeekday = createFormat({ weekday: 'short' })
/** "Dec 24" */
export const formatDay = createFormat({ month: 'short', day: 'numeric' })

export function getYear(date: LocalDate): string {
  return date.slice(0, 4)
}

export function getDayNumber(date: LocalDate): number {
  return Number(date.slice(8))
}

/** "Monday — Dec 14, 2026" */
export function getDayTitle(date: LocalDate): string {
  return `${formatWeekday(date)} — ${formatDay(date)}, ${getYear(date)}`
}

/** "Mon — Dec 14" */
export function getShortDayTitle(date: LocalDate): string {
  return `${formatShortWeekday(date)} — ${formatDay(date)}`
}

/** "Mon 14" */
export function getColumnTitle(date: LocalDate): {
  weekday: string
  day: number
} {
  return { weekday: formatShortWeekday(date), day: getDayNumber(date) }
}

/** "Wednesday — Dec 23", with the year when it is not the current one. */
export function getAgendaTitle(date: LocalDate, today: LocalDate): string {
  return getYear(date) === getYear(today)
    ? `${formatWeekday(date)} — ${formatDay(date)}`
    : getDayTitle(date)
}

/** The month as a way back: "December", or "Jan 2027" when it is in another year. */
export function getMonthLabel(date: LocalDate, today: LocalDate): string {
  return getYear(date) === getYear(today)
    ? formatMonth(date)
    : `${formatShortMonth(date)} ${getYear(date)}`
}

/** The day as a way back: "Dec 24", with the year when it is another one. */
export function getDayLabel(date: LocalDate, today: LocalDate): string {
  return getYear(date) === getYear(today) ? formatDay(date) : formatMediumDate(date)
}

/** "9:05" or "20:00". The end of the day is "0:00". */
export function formatMinutes(minutes: number): string {
  const inDay = minutes % 1440
  return `${Math.floor(inDay / 60)}:${String(inDay % 60).padStart(2, '0')}`
}

/** Minutes since midnight on that clock. */
export function getMinutes(local: LocalMs): number {
  return Math.floor((local - toLocalMs(toLocalDate(local))) / MINUTE_MS)
}

/** "09:05", the form of time inputs and of the database. */
export function formatClock(minutes: number): string {
  return formatMinutes(minutes).padStart(5, '0')
}

/** The minutes since midnight of "09:05" or "09:05:00". */
export function parseClock(time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  return hours * 60 + minutes
}
