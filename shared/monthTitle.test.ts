import { expect, test } from 'vitest'
import { getMonthTitle } from './monthTitle'

test('returns the full English month name and the year', () => {
  expect(getMonthTitle(new Date(2026, 11, 23))).toEqual({ month: 'December', year: '2026' })
})

test('changes exactly at local midnight on New Year', () => {
  expect(getMonthTitle(new Date(2026, 11, 31, 23, 59, 59))).toEqual({
    month: 'December',
    year: '2026',
  })
  expect(getMonthTitle(new Date(2027, 0, 1))).toEqual({ month: 'January', year: '2027' })
})
