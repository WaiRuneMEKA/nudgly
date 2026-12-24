import { expect, test } from 'vitest'
import {
  formatFullDate,
  formatMinutes,
  formatMonth,
  formatMonthAndYear,
  getAgendaTitle,
  getColumnTitle,
  getDayNumber,
  getDayTitle,
  getMinutes,
  getMonthLabel,
  getShortDayTitle,
} from './dateNames.ts'
import { toLocalMs } from './localTime.ts'

test('names of months and days, in every timezone of the device', () => {
  expect(formatMonth('2026-12-01')).toBe('December')
  expect(formatMonthAndYear('2027-01-31')).toBe('January 2027')
  expect(formatFullDate('2026-12-23')).toBe('Wednesday, December 23, 2026')
  expect(getDayTitle('2026-12-14')).toBe('Monday — Dec 14, 2026')
  expect(getShortDayTitle('2026-12-14')).toBe('Mon — Dec 14')
  expect(getColumnTitle('2026-12-04')).toEqual({ weekday: 'Fri', day: 4 })
  expect(getDayNumber('2026-12-04')).toBe(4)
})

test('another year than the current one is named', () => {
  expect(getAgendaTitle('2026-12-23', '2026-12-01')).toBe('Wednesday — Dec 23')
  expect(getAgendaTitle('2027-01-01', '2026-12-01')).toBe('Friday — Jan 1, 2027')
  expect(getMonthLabel('2026-12-23', '2026-01-01')).toBe('December')
  expect(getMonthLabel('2027-01-14', '2026-12-31')).toBe('Jan 2027')
})

test('times use 24 hours', () => {
  expect([0, 65, 545, 1200, 1439, 1440].map(formatMinutes)).toEqual([
    '0:00',
    '1:05',
    '9:05',
    '20:00',
    '23:59',
    '0:00',
  ])
  expect(getMinutes(toLocalMs('2026-12-23') + 19.6 * 3_600_000 + 59_000)).toBe(1176)
})
