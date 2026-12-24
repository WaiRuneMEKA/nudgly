import { describe, expect, test } from 'vitest'
import {
  addDays,
  countDays,
  getLocalDate,
  getLocalMs,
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

test('clocks that change at a quarter of an hour are followed to the minute', () => {
  const show = (instant: string, zone: string) =>
    new Date(getLocalMs(new Date(instant), zone)).toISOString().slice(11, 16)
  // Lord Howe moves by half an hour, at 15:00 UTC.
  expect(show('2026-04-04T14:59:00Z', 'Australia/Lord_Howe')).toBe('01:59')
  expect(show('2026-04-04T15:01:00Z', 'Australia/Lord_Howe')).toBe('01:31')
  expect(show('2026-10-03T15:29:00Z', 'Australia/Lord_Howe')).toBe('01:59')
  expect(show('2026-10-03T15:31:00Z', 'Australia/Lord_Howe')).toBe('02:31')
  // Not at a quarter: the first reading must not count for the next minute.
  expect(show('2010-11-07T02:30:00Z', 'America/St_Johns')).toBe('00:00')
  expect(show('2010-11-07T02:32:00Z', 'America/St_Johns')).toBe('23:02')
  expect(show('1920-03-31T17:17:00Z', 'Asia/Bangkok')).toBe('23:59')
  expect(show('1920-03-31T17:18:00Z', 'Asia/Bangkok')).toBe('00:18')
})
