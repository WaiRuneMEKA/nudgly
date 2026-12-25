import { expect, test } from 'vitest'
import { parseTypedDate, parseTypedTime, stepDateTime } from './typedTimes.ts'

test.each([
  ['930', '09:30'],
  ['0930', '09:30'],
  ['9:30', '09:30'],
  ['09:30', '09:30'],
  ['9.30', '09:30'],
  [' 1430 ', '14:30'],
  ['9', '09:00'],
  ['21', '21:00'],
  ['0', '00:00'],
  ['2359', '23:59'],
  ['9pm', '21:00'],
  ['9:30 PM', '21:30'],
  ['12am', '00:00'],
  ['12:15 p.m.', '12:15'],
  ['๙:๓๐', '09:30'],
])('the time %j', (text, time) => {
  expect(parseTypedTime(text)).toBe(time)
})

test.each(['', 'abc', '24:00', '2400', '9:60', '960', '14.5', '9:5', '9:30:00', '-9', '13pm', '0am', '12345'])(
  '%j is no time',
  (text) => {
    expect(parseTypedTime(text)).toBeNull()
  },
)

test.each([
  ['2026-12-26', '2026-12-26'],
  ['12/26/2026', '2026-12-26'],
  ['12/26', '2026-12-26'],
  ['5/6/27', '2027-05-06'],
  ['26/12/2026', '2026-12-26'],
  ['26.12', '2026-12-26'],
  ['Dec 26, 2026', '2026-12-26'],
  ['december 26 2027', '2027-12-26'],
  ['dec 26', '2026-12-26'],
  ['26 Dec', '2026-12-26'],
  ['26 dec 2027', '2027-12-26'],
  ['2/29/2028', '2028-02-29'],
])('the date %j', (text, date) => {
  expect(parseTypedDate(text, '2026-12-23')).toBe(date)
})

test.each(['', 'soon', '26', '2/30/2026', '13/13/2026', '2/29/2026', 'foo 12', '2569-12-26', '1/1/1800'])(
  '%j is no date',
  (text) => {
    expect(parseTypedDate(text, '2026-12-23')).toBeNull()
  },
)

test('steps stop at the full quarters, and go on to the next day', () => {
  const at = (time: string) => ({ date: '2026-12-31', time })
  expect(stepDateTime(at('09:00'), 1, 15)).toEqual(at('09:15'))
  expect(stepDateTime(at('09:07'), 1, 15)).toEqual(at('09:15'))
  expect(stepDateTime(at('09:07'), -1, 15)).toEqual(at('09:00'))
  expect(stepDateTime(at('23:45'), 1, 15)).toEqual({ date: '2027-01-01', time: '00:00' })
  expect(stepDateTime(at('00:00'), -1, 60)).toEqual({ date: '2026-12-30', time: '23:00' })
})
