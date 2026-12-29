import { expect, test } from 'vitest'
import { getAlertText } from './alertText.ts'
import type { OccurrenceTime } from './recurrence.ts'

const BANGKOK = 'Asia/Bangkok'
/** 14:00 on Saturday in Bangkok */
const NOW = new Date('2026-12-26T07:00:00Z')

const at = (start: string, end: string | null = null): OccurrenceTime => ({
  allDay: false,
  start: new Date(start),
  end: end === null ? null : new Date(end),
})
const on = (startDate: string, endDate = startDate): OccurrenceTime => ({
  allDay: true,
  startDate,
  endDate,
})
const task = (time: OccurrenceTime | null, now = NOW, timezone = BANGKOK) =>
  getAlertText({ category: 'Homework', kind: 'task', time }, now, timezone)
const event = (time: OccurrenceTime | null, now = NOW, timezone = BANGKOK) =>
  getAlertText({ category: 'Exam', kind: 'event', time }, now, timezone)

test('a task says when it is due', () => {
  expect(task(at('2026-12-26T16:59:00Z'))).toBe('Homework · Due today at 23:59')
  expect(task(at('2026-12-27T02:00:00Z'))).toBe('Homework · Due tomorrow at 09:00')
  expect(task(at('2026-12-28T02:00:00Z'))).toBe('Homework · Due Mon, Dec 28 at 09:00')
  expect(task(at('2027-01-04T02:05:00Z'))).toBe('Homework · Due Mon, Jan 4, 2027 at 09:05')
  expect(task(at('2026-12-26T17:00:00Z'))).toBe('Homework · Due tomorrow at 00:00')
})

test('a task for a whole day', () => {
  expect(task(on('2026-12-26'))).toBe('Homework · Due today')
  expect(task(on('2026-12-27'))).toBe('Homework · Due tomorrow')
  expect(task(on('2026-12-28'))).toBe('Homework · Due Mon, Dec 28')
})

test('a task without a date has only its category', () => {
  expect(task(null)).toBe('Homework')
})

test('an event says when it starts', () => {
  expect(event(at('2026-12-26T02:00:00Z', '2026-12-26T03:00:00Z'))).toBe('Exam · Today at 09:00')
  expect(event(at('2026-12-27T02:00:00Z', '2026-12-27T03:00:00Z'))).toBe('Exam · Tomorrow at 09:00')
  expect(event(on('2026-12-26'))).toBe('Exam · Today')
  expect(event(on('2026-12-27'))).toBe('Exam · Tomorrow')
  expect(event(on('2026-12-28'))).toBe('Exam · Mon, Dec 28')
})

test('an event that has begun keeps its first day', () => {
  expect(event(on('2026-12-24', '2026-12-28'))).toBe('Exam · Thu, Dec 24')
  expect(event(at('2026-12-25T02:00:00Z', '2026-12-28T02:00:00Z'))).toBe('Exam · Fri, Dec 25 at 09:00')
})

test('today is the one of the given timezone', () => {
  const due = at('2026-12-27T02:00:00Z')
  expect(task(due, NOW, 'America/New_York')).toBe('Homework · Due today at 21:00')
  // It is Sunday in Kiritimati, and dates without a time are the same everywhere.
  const late = new Date('2026-12-26T12:00:00Z')
  expect(task(on('2026-12-27'), late, 'Pacific/Kiritimati')).toBe('Homework · Due today')
  expect(task(on('2026-12-27'), late, 'America/New_York')).toBe('Homework · Due tomorrow')
})

test('the words also work at the end of a year', () => {
  const now = new Date('2026-12-31T05:00:00Z')
  expect(task(on('2027-01-01'), now)).toBe('Homework · Due tomorrow')
  expect(event(on('2026-12-30'), new Date('2027-01-01T05:00:00Z'))).toBe('Exam · Wed, Dec 30, 2026')
})
