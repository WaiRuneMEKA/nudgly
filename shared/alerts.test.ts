import { describe, expect, test } from 'vitest'
import { getAlerts, type Reminder } from './alerts.ts'
import type { OccurrenceState, ScheduledItem } from './recurrence.ts'
import { cancelled, completed, createAllDay, createItem } from './testItems.ts'

const EMPTY = { minutes_before: null, days_before: null, at_time: null, remind_at: null }
const relative = (minutes: number): Reminder => ({
  ...EMPTY,
  type: 'relative',
  minutes_before: minutes,
})
const allDay = (days: number, time: string): Reminder => ({
  ...EMPTY,
  type: 'all_day',
  days_before: days,
  at_time: time,
})
const absolute = (instant: string): Reminder => ({ ...EMPTY, type: 'absolute', remind_at: instant })

function getTimes(
  item: ScheduledItem,
  reminders: Reminder[],
  states: OccurrenceState[] = [],
  range = { from: '2026-12-01T00:00:00Z', to: '2027-02-01T00:00:00Z' },
) {
  return getAlerts(item, states, reminders, {
    from: new Date(range.from),
    to: new Date(range.to),
  }).map(({ occurrence, fireAt }) => `${occurrence.key} ${fireAt.toISOString().slice(0, 16)}`)
}

test('relative alerts count back from the start', () => {
  const item = createItem({ start_at: '2026-12-28T02:00:00Z' })
  expect(getTimes(item, [relative(0), relative(1440), relative(15)])).toEqual([
    'single 2026-12-27T02:00',
    'single 2026-12-28T01:45',
    'single 2026-12-28T02:00',
  ])
})

test('all-day alerts are at a local time in the timezone of the item', () => {
  const reminders = [allDay(0, '09:00:00'), allDay(1, '20:30')]
  expect(getTimes(createAllDay('2027-01-01'), reminders)).toEqual([
    'single 2026-12-31T13:30',
    'single 2027-01-01T02:00',
  ])
  expect(
    getTimes(createAllDay('2027-01-01', { timezone: 'America/New_York' }), [allDay(0, '09:00')]),
  ).toEqual(['single 2027-01-01T14:00'])
})

test('all-day alerts follow the clock when it changes', () => {
  // New York changes on 8 March 2026.
  const item = createAllDay('2026-03-08', { timezone: 'America/New_York' })
  const range = { from: '2026-03-01T00:00:00Z', to: '2026-03-31T00:00:00Z' }
  expect(getTimes(item, [allDay(0, '09:00'), allDay(1, '09:00')], [], range)).toEqual([
    'single 2026-03-07T14:00',
    'single 2026-03-08T13:00',
  ])
})

test('absolute alerts work without a date and far away from it', () => {
  const reminders = [absolute('2026-12-25T02:00:00Z')]
  expect(getTimes(createItem(), reminders)).toEqual(['single 2026-12-25T02:00'])
  expect(getTimes(createAllDay('2028-01-01'), reminders)).toEqual(['single 2026-12-25T02:00'])
})

test('a series has alerts for each occurrence in the range', () => {
  const item = createItem({ start_at: '2020-01-06T02:00:00Z', rrule: 'FREQ=WEEKLY;BYDAY=MO' })
  const range = { from: '2026-12-01T00:00:00Z', to: '2026-12-15T00:00:00Z' }
  expect(getTimes(item, [relative(40320), relative(10)], [], range)).toEqual([
    '2026-12-07 2026-12-07T01:50',
    '2027-01-04 2026-12-07T02:00',
    '2026-12-14 2026-12-14T01:50',
    '2027-01-11 2026-12-14T02:00',
  ])
})

test('the range includes its start and not its end', () => {
  const item = createItem({ start_at: '2026-12-28T02:00:00Z' })
  const at = '2026-12-28T02:00:00Z'
  expect(getTimes(item, [relative(0)], [], { from: at, to: '2026-12-28T02:01:00Z' })).toHaveLength(1)
  expect(getTimes(item, [relative(0)], [], { from: '2026-12-28T01:00:00Z', to: at })).toEqual([])
})

describe('no alerts', () => {
  const series = createAllDay('2026-12-28', { rrule: 'FREQ=DAILY;UNTIL=20261230' })

  test('for completed and cancelled occurrences', () => {
    expect(
      getTimes(series, [allDay(0, '09:00')], [completed('2026-12-28'), cancelled('2026-12-29')]),
    ).toEqual(['2026-12-30 2026-12-30T02:00'])
    expect(getTimes(createItem(), [absolute('2026-12-25T02:00:00Z')], [completed('single')])).toEqual([])
  })

  test('for deleted items', () => {
    const deleted_at = '2026-12-20T00:00:00Z'
    expect(getTimes({ ...series, deleted_at }, [allDay(0, '09:00')])).toEqual([])
    expect(getTimes(createItem({ deleted_at }), [absolute('2026-12-25T02:00:00Z')])).toEqual([])
  })

  test('for reminders that do not fit the schedule', () => {
    expect(getTimes(series, [relative(5), absolute('2026-12-25T02:00:00Z')])).toEqual([])
    expect(getTimes(createItem(), [relative(5), allDay(0, '09:00')])).toEqual([])
    expect(getTimes(createItem({ start_at: '2026-12-28T02:00:00Z' }), [allDay(0, '09:00')])).toEqual([])
  })
})

test('two reminders for the same moment give one alert', () => {
  const item = createItem({ start_at: '2026-12-28T02:00:00Z' })
  expect(getTimes(item, [relative(60), absolute('2026-12-28T01:00:00Z')])).toEqual([
    'single 2026-12-28T01:00',
  ])
})
