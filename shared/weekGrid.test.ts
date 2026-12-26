import { describe, expect, test } from 'vitest'
import { addDays, getWeekday } from './localTime.ts'
import { getMonthIndex, MONTH_COUNT } from './monthGrid.ts'
import {
  DRAWN_WEEKS,
  getDrawnWeeks,
  getMainMonth,
  getMonthTop,
  getWeekDate,
  getWeekIndex,
  moveDrawnWeeks,
  VISIBLE_WEEKS,
  WEEK_COUNT,
} from './weekGrid.ts'

const month = (text: string) => getMonthIndex(`${text}-01`)
const week = (date: string) => getWeekIndex(date)

test('weeks are numbered from Sunday to Saturday without gaps', () => {
  expect(getWeekDate(0)).toBe('1899-12-31')
  expect(week('1900-01-06')).toBe(0)
  expect(week('1900-01-07')).toBe(1)
  expect(week('2026-12-27') - week('2026-12-26')).toBe(1)
  expect(getWeekDate(week('2026-12-23'))).toBe('2026-12-20')
  for (let index = 0; index < WEEK_COUNT; index += 97) {
    expect(getWeekday(getWeekDate(index))).toBe(0)
    expect(week(addDays(getWeekDate(index), 6))).toBe(index)
  }
  expect(week('2199-12-31')).toBe(WEEK_COUNT - 1)
})

describe('the month that shows', () => {
  test('is the one whose first week is at the top', () => {
    for (let index = 0; index < MONTH_COUNT; index += 7) {
      expect(getMainMonth(getMonthTop(index))).toBe(index)
    }
    expect(getMainMonth(getMonthTop(MONTH_COUNT - 1))).toBe(MONTH_COUNT - 1)
    expect(getMonthTop(MONTH_COUNT - 1)).toBe(WEEK_COUNT - VISIBLE_WEEKS)
  })

  test('is the one with the most days', () => {
    // From 22 November to 2 January, and one week less and more
    expect(getMainMonth(week('2026-11-22'))).toBe(month('2026-12'))
    expect(getMainMonth(week('2026-11-15'))).toBe(month('2026-12'))
    // 21 days of November and as many of December, then the first of them a little less
    expect(getMainMonth(week('2026-11-08'))).toBe(month('2026-11'))
    expect(getMainMonth(week('2026-11-08') + 0.8)).toBe(month('2026-12'))
    expect(getMainMonth(week('2026-12-20'))).toBe(month('2027-01'))
  })
})

describe('the drawn weeks', () => {
  /** Scrolls in small steps and returns how often other weeks were drawn. */
  const scroll = (from: number, to: number) => {
    let first = getDrawnWeeks(from)
    let count = 0
    const step = Math.sign(to - from) * 0.3
    for (let top = from; Math.sign(to - top) === Math.sign(step); top += step) {
      const next = moveDrawnWeeks(first, top)
      if (next !== first) count++
      first = next
      expect(first).toBeLessThanOrEqual(Math.max(top, 0))
      expect(first + DRAWN_WEEKS).toBeGreaterThanOrEqual(Math.min(top + VISIBLE_WEEKS, WEEK_COUNT))
      // It stays where it is.
      expect(moveDrawnWeeks(first, top)).toBe(first)
    }
    return count
  }

  test('always cover the visible ones, and seldom change', () => {
    const start = week('2026-12-23')
    expect(scroll(start, start + 100)).toBeLessThan(15)
    expect(scroll(start, start - 100)).toBeLessThan(15)
    expect(scroll(10, -0.2)).toBeLessThan(3)
    expect(scroll(WEEK_COUNT - 20, WEEK_COUNT - VISIBLE_WEEKS)).toBeLessThan(3)
  })

  test('follow a jump', () => {
    const first = moveDrawnWeeks(5000, 9000)
    expect(first).toBeLessThan(9000)
    expect(first + DRAWN_WEEKS).toBeGreaterThan(9000 + VISIBLE_WEEKS)
  })

  test('turning back at once does not change them again', () => {
    let first = getDrawnWeeks(5000)
    let top = 5000
    while (moveDrawnWeeks(first, top) === first) top += 0.1
    first = moveDrawnWeeks(first, top)
    expect(moveDrawnWeeks(first, top - 0.9)).toBe(first)
  })
})
