import { describe, expect, test } from 'vitest'
import { getDueGroup, isOverdue, type DueGroup } from './dueDate.ts'
import type { OccurrenceTime } from './recurrence.ts'

const BANGKOK = 'Asia/Bangkok'

/** "2026-12-23" is an all-day task and "2026-12-23T11:59" one at a time in Bangkok. */
function due(text: string): OccurrenceTime {
  return text.includes('T')
    ? { allDay: false, start: new Date(`${text}:00+07:00`), end: null }
    : { allDay: true, startDate: text, endDate: text }
}

const getGroup = (text: string, now: string, timezone = BANGKOK) =>
  getDueGroup({ time: due(text), completedAt: null }, new Date(now), timezone)

describe('on Wednesday 23 December 2026 at 12:00', () => {
  test.each<[string, DueGroup]>([
    ['2026-12-22', 'overdue'],
    ['2026-12-23T11:59', 'overdue'],
    ['2026-12-23T12:00', 'today'],
    ['2026-12-23T23:59', 'today'],
    ['2026-12-23', 'today'],
    ['2026-12-24', 'this-week'],
    ['2026-12-24T00:00', 'this-week'],
    ['2026-12-26', 'this-week'],
    ['2026-12-26T23:59', 'this-week'],
    ['2026-12-27', 'next-week'],
    ['2026-12-27T00:00', 'next-week'],
    ['2027-01-02', 'next-week'],
    ['2027-01-03', 'later'],
  ])('%s is in %s', (text, group) => {
    expect(getGroup(text, '2026-12-23T12:00:00+07:00')).toBe(group)
  })
})

test('on a Saturday nothing is left of this week', () => {
  const now = '2026-12-26T12:00:00+07:00'
  expect(getGroup('2026-12-26', now)).toBe('today')
  expect(getGroup('2026-12-27', now)).toBe('next-week')
  expect(getGroup('2027-01-02', now)).toBe('next-week')
  expect(getGroup('2027-01-03', now)).toBe('later')
})

test('on a Sunday the whole week is left', () => {
  const now = '2026-12-27T00:00:00+07:00'
  expect(getGroup('2026-12-26', now)).toBe('overdue')
  expect(getGroup('2027-01-02', now)).toBe('this-week')
  expect(getGroup('2027-01-03', now)).toBe('next-week')
})

test('a completed task and one without a date have their own groups', () => {
  const now = new Date('2026-12-23T12:00:00+07:00')
  const completedAt = '2026-12-23T00:00:00Z'
  expect(getDueGroup({ time: due('2026-12-01'), completedAt }, now, BANGKOK)).toBe('completed')
  expect(getDueGroup({ time: null, completedAt }, now, BANGKOK)).toBe('completed')
  expect(getDueGroup({ time: null, completedAt: null }, now, BANGKOK)).toBe('no-date')
})

test('an all-day task is due at the end of the day on the screen', () => {
  const task = due('2026-12-23')
  expect(isOverdue(task, new Date('2026-12-23T23:59:59+07:00'), BANGKOK)).toBe(false)
  expect(isOverdue(task, new Date('2026-12-24T00:00:00+07:00'), BANGKOK)).toBe(true)
  // At the same moment it is still 23 December in Los Angeles.
  expect(isOverdue(task, new Date('2026-12-24T00:00:00+07:00'), 'America/Los_Angeles')).toBe(false)
})

test('a time belongs to the day on the screen', () => {
  // 24 December 08:00 in Bangkok is 23 December 17:00 in Los Angeles.
  const now = '2026-12-23T12:00:00-08:00'
  expect(getGroup('2026-12-24T08:00', now, 'America/Los_Angeles')).toBe('today')
})
