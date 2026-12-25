import { formatMonth, formatDay, formatWeekday, getYear } from './dateNames.ts'
import { addDays, getWeekStart, type LocalDate } from './localTime.ts'
import {
  clampDate,
  FIRST_YEAR,
  getDefaultDay,
  getMonthIndex,
  LAST_YEAR,
  MONTH_COUNT,
} from './monthGrid.ts'

/** The views of the Mac calendar, in the order of its buttons. */
export const VIEWS = ['day', 'week', 'month', 'year'] as const
export type View = (typeof VIEWS)[number]

export interface ViewTitle {
  /** In bold */
  strong: string
  rest: string
  /** On a line of its own, for a day */
  weekday?: string
}

/** Such as "December 2026", or "November – December 2026" for a week in both. */
export function getViewTitle(view: View, date: LocalDate): ViewTitle {
  const year = getYear(date)
  switch (view) {
    case 'year':
      return { strong: '', rest: year }
    case 'month':
      return { strong: formatMonth(date), rest: year }
    case 'day':
      return {
        strong: `${formatMonth(date)} ${Number(date.slice(8))},`,
        rest: year,
        weekday: formatWeekday(date),
      }
    case 'week': {
      const first = getWeekStart(date)
      const last = addDays(first, 6)
      const firstMonth = formatMonth(first)
      const lastMonth = formatMonth(last)
      if (firstMonth === lastMonth) return { strong: lastMonth, rest: year }
      const firstYear = getYear(first)
      const lastYear = getYear(last)
      return firstYear === lastYear
        ? { strong: `${firstMonth} – ${lastMonth}`, rest: lastYear }
        : {
            strong: `${firstMonth} ${firstYear} – ${lastMonth}`,
            rest: lastYear,
          }
    }
  }
}

const clamp = (value: number, last: number) => Math.min(Math.max(value, 0), last)

/** The same view one step later, or earlier. A month or a year opens with today when it has it. */
export function moveView(view: View, date: LocalDate, step: 1 | -1, today: LocalDate): LocalDate {
  switch (view) {
    case 'day':
      return clampDate(addDays(date, step))
    case 'week':
      return clampDate(addDays(date, step * 7))
    case 'month':
      return getDefaultDay(clamp(getMonthIndex(date) + step, MONTH_COUNT - 1), today)
    case 'year': {
      const last = LAST_YEAR - FIRST_YEAR
      const year = FIRST_YEAR + clamp(Number(getYear(date)) - FIRST_YEAR + step, last)
      return String(year) === getYear(today) ? today : `${year}-01-01`
    }
  }
}

/** Such as "Wednesday, Dec 23", for the head of a list. */
export const getDayHeading = (date: LocalDate) => `${formatWeekday(date)}, ${formatDay(date)}`
