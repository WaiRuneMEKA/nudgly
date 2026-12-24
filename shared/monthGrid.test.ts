import { describe, expect, test } from 'vitest'
import {
  clampDate,
  countMonthWeeks,
  findIndexAt,
  getDefaultDay,
  getMonthEnd,
  getMonthIndex,
  getMonthOffsets,
  getMonthStart,
  getMonthWeeks,
  isCalendarDate,
  MONTH_COUNT,
} from './monthGrid.ts'

const index = (month: string) => getMonthIndex(`${month}-01`)

test('months are numbered without gaps', () => {
  expect(index('1900-01')).toBe(0)
  expect(getMonthIndex('2027-01-31') - getMonthIndex('2026-12-01')).toBe(1)
  expect(getMonthStart(getMonthIndex('2026-12-23'))).toBe('2026-12-01')
  expect(getMonthStart(MONTH_COUNT - 1)).toBe('2199-12-01')
})

test('months end on their last day', () => {
  expect(
    ['2026-12', '2026-11', '2027-02', '2028-02', '2100-02'].map(index).map(getMonthEnd),
  ).toEqual(['2026-12-31', '2026-11-30', '2027-02-28', '2028-02-29', '2100-02-28'])
})

describe('weeks', () => {
  test('run from Sunday to Saturday and leave out other months', () => {
    const weeks = getMonthWeeks(index('2026-12'))
    expect(weeks).toHaveLength(5)
    expect(weeks[0]).toEqual([
      null,
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ])
    expect(weeks[4]).toEqual([
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      null,
      null,
    ])
  })

  test('a month has 4 to 6 of them', () => {
    // February 2026 starts on a Sunday, and May 2026 on a Friday.
    expect(countMonthWeeks(index('2026-02'))).toBe(4)
    expect(countMonthWeeks(index('2026-05'))).toBe(6)
    for (let month = 0; month < MONTH_COUNT; month += 7) {
      expect(getMonthWeeks(month)).toHaveLength(countMonthWeeks(month))
    }
  })
})

test('offsets and positions belong together', () => {
  const offsets = getMonthOffsets(50, 30)
  expect(offsets).toHaveLength(MONTH_COUNT + 1)
  const december = index('2026-12')
  const start = offsets[december] ?? 0
  expect((offsets[december + 1] ?? 0) - start).toBe(280)
  expect(findIndexAt(offsets, start)).toBe(december)
  expect(findIndexAt(offsets, start - 1)).toBe(december - 1)
  expect(findIndexAt(offsets, start + 279)).toBe(december)
  expect(findIndexAt(offsets, -100)).toBe(0)
  expect(findIndexAt(offsets, 1e9)).toBe(MONTH_COUNT - 1)
})

test('the day to show in a month is today, or the first', () => {
  expect(getDefaultDay(index('2026-12'), '2026-12-23')).toBe('2026-12-23')
  expect(getDefaultDay(index('2027-01'), '2026-12-23')).toBe('2027-01-01')
})

test('only real dates in the range of the calendar are accepted', () => {
  expect(['2026-12-23', '1900-01-01', '2199-12-31'].every(isCalendarDate)).toBe(true)
  for (const text of [
    '',
    '2026-12',
    '2026-02-30',
    '1899-12-31',
    '2200-01-01',
    '2026-12-23T00:00',
  ]) {
    expect(isCalendarDate(text), text).toBe(false)
  }
  expect(['1800-01-01', '2026-12-23', '2300-01-01'].map(clampDate)).toEqual([
    '1900-01-01',
    '2026-12-23',
    '2199-12-31',
  ])
})
