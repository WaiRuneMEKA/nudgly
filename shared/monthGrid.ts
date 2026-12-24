import { addDays, getWeekday, isLocalDate, type LocalDate } from './localTime.ts'

/** The years that the calendar can show, which are the dates that the database accepts. */
export const FIRST_YEAR = 1900
export const LAST_YEAR = 2199
export const FIRST_DATE = `${FIRST_YEAR}-01-01`
export const LAST_DATE = `${LAST_YEAR}-12-31`
export const MONTH_COUNT = (LAST_YEAR - FIRST_YEAR + 1) * 12

/** Whether the text is a date that the calendar can show, for example one from an address. */
export function isCalendarDate(text: string): boolean {
  return isLocalDate(text) && text >= FIRST_DATE && text <= LAST_DATE
}

export function clampDate(date: LocalDate): LocalDate {
  if (date < FIRST_DATE) return FIRST_DATE
  return date > LAST_DATE ? LAST_DATE : date
}

/** Months are numbered from January of the first year. */
export function getMonthIndex(date: LocalDate): number {
  return (Number(date.slice(0, 4)) - FIRST_YEAR) * 12 + Number(date.slice(5, 7)) - 1
}

/** The first day of the month. */
export function getMonthStart(index: number): LocalDate {
  const year = FIRST_YEAR + Math.floor(index / 12)
  return `${year}-${String((index % 12) + 1).padStart(2, '0')}-01`
}

export function getMonthEnd(index: number): LocalDate {
  return addDays(getMonthStart(index + 1), -1)
}

/** Today when it is in the month, otherwise the first day. */
export function getDefaultDay(index: number, today: LocalDate): LocalDate {
  return getMonthIndex(today) === index ? today : getMonthStart(index)
}

/** The weeks of a month from Sunday to Saturday. Days of other months are null. */
export function getMonthWeeks(index: number): (LocalDate | null)[][] {
  const first = getMonthStart(index)
  const last = Number(getMonthEnd(index).slice(8))
  const blank = getWeekday(first)
  return Array.from({ length: Math.ceil((blank + last) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const day = week * 7 + weekday - blank
      return day >= 0 && day < last ? addDays(first, day) : null
    }),
  )
}

export function countMonthWeeks(index: number): number {
  return Math.ceil((getWeekday(getMonthStart(index)) + Number(getMonthEnd(index).slice(8))) / 7)
}

/**
 * Where each month starts when all of them are below each other. The last number is the total height.
 */
export function getMonthOffsets(rowHeight: number, headingHeight: number): number[] {
  const offsets = [0]
  for (let index = 0, offset = 0; index < MONTH_COUNT; index++) {
    offset += headingHeight + countMonthWeeks(index) * rowHeight
    offsets.push(offset)
  }
  return offsets
}

/** The index of the part at a position. Positions outside give the first or the last part. */
export function findIndexAt(offsets: readonly number[], position: number): number {
  let low = 0
  let high = offsets.length - 2
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if ((offsets[middle] ?? 0) <= position) low = middle
    else high = middle - 1
  }
  return low
}
