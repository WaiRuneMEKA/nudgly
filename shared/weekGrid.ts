import { addDays, countDays, getWeekStart, type LocalDate } from './localTime.ts'
import { FIRST_DATE, getMonthIndex, getMonthStart, LAST_DATE, MONTH_COUNT } from './monthGrid.ts'

/** The weeks that fill the height of a month on a Mac */
export const VISIBLE_WEEKS = 6
/** The weeks that are drawn, of which most lie above and below the visible ones */
export const DRAWN_WEEKS = 32
/** When fewer than these are left ahead, other weeks are drawn. */
const SPARE_WEEKS = 5
/** What stays drawn on the side where the scrolling comes from. More than the others, or it would move back. */
const WEEKS_BEHIND = 6

const FIRST_WEEK = getWeekStart(FIRST_DATE)

/** Weeks are numbered from the one with the first date. */
export const getWeekIndex = (date: LocalDate) => Math.floor(countDays(FIRST_WEEK, date) / 7)
/** The Sunday of the week. */
export const getWeekDate = (index: number): LocalDate => addDays(FIRST_WEEK, index * 7)

export const WEEK_COUNT = getWeekIndex(LAST_DATE) + 1
/** The last week that can be at the top */
const LAST_TOP = WEEK_COUNT - VISIBLE_WEEKS

const clamp = (value: number, last: number) => Math.min(Math.max(value, 0), last)

/** The week that is at the top when a month is opened. */
export const getMonthTop = (month: number) =>
  clamp(getWeekIndex(getMonthStart(month)), LAST_TOP)

/** The month with the most days in sight. The top is a week, with a fraction in the middle of one. */
export function getMainMonth(top: number): number {
  const days = new Map<number, number>()
  for (let week = Math.floor(top); week < top + VISIBLE_WEEKS; week++) {
    const part = Math.min(week + 1, top + VISIBLE_WEEKS) - Math.max(week, top)
    const first = getWeekDate(week)
    const month = getMonthIndex(first)
    const next = getMonthIndex(addDays(first, 6))
    const inNext = next === month ? 0 : Number(addDays(first, 6).slice(8))
    days.set(month, (days.get(month) ?? 0) + (7 - inNext) * part)
    if (inNext > 0) days.set(next, (days.get(next) ?? 0) + inNext * part)
  }
  const [[main] = [0]] = [...days].sort((a, b) => b[1] - a[1])
  return clamp(main, MONTH_COUNT - 1)
}

/**
 * The first of the drawn weeks. It stays the same while enough of them are left on both sides, and then
 * moves far enough to do so for a while.
 */
export function moveDrawnWeeks(first: number, top: number): number {
  const isNearStart = top < first + SPARE_WEEKS && first > 0
  const isNearEnd =
    top + VISIBLE_WEEKS > first + DRAWN_WEEKS - SPARE_WEEKS && first < WEEK_COUNT - DRAWN_WEEKS
  if (!isNearStart && !isNearEnd) return first
  const next = isNearEnd
    ? Math.floor(top) - WEEKS_BEHIND
    : Math.ceil(top) + VISIBLE_WEEKS + WEEKS_BEHIND - DRAWN_WEEKS
  return clamp(next, WEEK_COUNT - DRAWN_WEEKS)
}

/** The first of the drawn weeks around the visible ones. */
export const getDrawnWeeks = (top: number) =>
  clamp(Math.round(top - (DRAWN_WEEKS - VISIBLE_WEEKS) / 2), WEEK_COUNT - DRAWN_WEEKS)
