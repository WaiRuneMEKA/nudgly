import { describe, expect, test } from 'vitest'
import {
  addDays,
  countDays,
  getLocalDate,
  isLocalDate,
  toExclusiveEnd,
  toInclusiveEnd,
  toInstant,
  toLocalMs,
} from './localTime.ts'

const at = (text: string, timezone: string) =>
  toInstant(Date.parse(`${text}Z`), timezone).toISOString()

test.each([
  ['2026-12-28', true],
  ['2028-02-29', true],
  ['2027-02-29', false],
  ['2026-13-01', false],
  ['2026-12-28T00:00', false],
  ['', false],
])('isLocalDate(%j) is %j', (text, expected) => {
  expect(isLocalDate(text)).toBe(expected)
})

test('adds and counts days across months, years and leap days', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
  expect(countDays('2026-12-28', '2027-01-04')).toBe(7)
})

test('converts between the last day and the day after it', () => {
  expect(toExclusiveEnd('2026-12-31')).toBe('2027-01-01')
  expect(toInclusiveEnd('2027-01-01')).toBe('2026-12-31')
})

test('the date depends on the timezone and not on the device', () => {
  const instant = new Date('2026-12-28T18:00:00Z')
  expect(getLocalDate(instant, 'Asia/Bangkok')).toBe('2026-12-29')
  expect(getLocalDate(instant, 'America/Los_Angeles')).toBe('2026-12-28')
  expect(getLocalDate(instant, 'Pacific/Kiritimati')).toBe('2026-12-29')
})

describe('toInstant', () => {
  test('converts ordinary times', () => {
    expect(at('2026-12-28T09:00', 'Asia/Bangkok')).toBe('2026-12-28T02:00:00.000Z')
    expect(at('2026-07-01T09:00', 'America/New_York')).toBe('2026-07-01T13:00:00.000Z')
    expect(at('2026-12-28T09:00', 'Asia/Kolkata')).toBe('2026-12-28T03:30:00.000Z')
    expect(at('2026-12-28T09:00', 'America/St_Johns')).toBe('2026-12-28T12:30:00.000Z')
  })

  test('moves a skipped time forward by the length of the gap', () => {
    // New York goes from 02:00 to 03:00 on 8 March 2026.
    expect(at('2026-03-08T01:59', 'America/New_York')).toBe('2026-03-08T06:59:00.000Z')
    expect(at('2026-03-08T02:30', 'America/New_York')).toBe('2026-03-08T07:30:00.000Z')
    expect(at('2026-03-08T03:00', 'America/New_York')).toBe('2026-03-08T07:00:00.000Z')
  })

  test('takes the first of two equal times', () => {
    // New York goes from 02:00 back to 01:00 on 1 November 2026.
    expect(at('2026-11-01T00:59', 'America/New_York')).toBe('2026-11-01T04:59:00.000Z')
    expect(at('2026-11-01T01:30', 'America/New_York')).toBe('2026-11-01T05:30:00.000Z')
    expect(at('2026-11-01T02:00', 'America/New_York')).toBe('2026-11-01T07:00:00.000Z')
    expect(at('2026-10-25T02:30', 'Europe/Paris')).toBe('2026-10-25T00:30:00.000Z')
  })

  test('works when midnight itself is skipped', () => {
    // Beirut goes from 00:00 to 01:00 on 29 March 2026.
    expect(toInstant(toLocalMs('2026-03-29'), 'Asia/Beirut').toISOString()).toBe(
      '2026-03-28T22:00:00.000Z',
    )
  })

  test('refuses an unknown timezone', () => {
    expect(() => at('2026-12-28T09:00', 'Mars/Olympus')).toThrow('Unknown timezone')
  })
})
