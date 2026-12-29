import { expect, test } from 'vitest'
import { createAllDayAlert, createFixedAlert, createRelativeAlert } from './alertChoices.ts'
import type { Reminder } from './alerts.ts'
import {
  countComingAlerts,
  describePassedAlerts,
  getChangedAlerts,
  getPassedAlerts,
} from './passedAlerts.ts'
import type { OccurrenceState, ScheduledItem } from './recurrence.ts'
import { cancelled, completed, createAllDay, createItem } from './testItems.ts'

const ZONE = 'Asia/Bangkok'
const NOW = '2026-12-23T05:20:40Z'
const hasPassed = (
  item: ScheduledItem,
  reminder: Reminder,
  now = NOW,
  states: OccurrenceState[] = [],
) => getPassedAlerts(item, states, [reminder], new Date(now)).length === 1

test('an alert of the current minute is still sent', () => {
  const item = createItem({ start_at: '2026-12-23T05:30:00Z' })
  expect(hasPassed(item, createRelativeAlert(10))).toBe(false)
  expect(hasPassed(item, createRelativeAlert(10), '2026-12-23T05:21:00Z')).toBe(true)
  expect(hasPassed(item, createRelativeAlert(11))).toBe(true)
  expect(hasPassed(item, createRelativeAlert(5))).toBe(false)
})

test('all-day items, and items far away', () => {
  expect(hasPassed(createAllDay('2026-12-23'), createAllDayAlert(0, '09:00'))).toBe(true)
  expect(hasPassed(createAllDay('2026-12-23'), createAllDayAlert(0, '13:00'))).toBe(false)
  expect(hasPassed(createAllDay('2026-12-24'), createAllDayAlert(1, '09:00'))).toBe(true)
  expect(hasPassed(createAllDay('2199-12-28'), createAllDayAlert(0, '09:00'))).toBe(false)
  expect(hasPassed(createAllDay('1950-01-01'), createAllDayAlert(0, '09:00'))).toBe(true)
})

test('an alert at a fixed time, also without a date or long before the item', () => {
  const past = createFixedAlert('2026-12-23', '12:19', ZONE)
  const next = createFixedAlert('2026-12-23', '12:20', ZONE)
  for (const item of [createItem(), createAllDay('2030-01-01'), createAllDay('2020-01-01')]) {
    expect(hasPassed(item, past)).toBe(true)
    expect(hasPassed(item, next)).toBe(false)
  }
})

test('a series only when no occurrence is left', () => {
  const start_at = '2026-12-01T02:00:00Z'
  const alert = createRelativeAlert(0)
  const daily = (rrule: string) => createItem({ start_at, rrule })
  expect(hasPassed(daily('FREQ=DAILY'), alert)).toBe(false)
  expect(hasPassed(daily('FREQ=YEARLY'), alert)).toBe(false)
  expect(hasPassed(daily('FREQ=DAILY;UNTIL=20261224'), alert)).toBe(false)
  expect(hasPassed(daily('FREQ=DAILY;UNTIL=20261223'), alert)).toBe(true)
  // There is one more, but its alert was yesterday.
  expect(hasPassed(daily('FREQ=DAILY;UNTIL=20261224'), createRelativeAlert(2880))).toBe(true)
  for (const state of [completed('2026-12-24'), cancelled('2026-12-24')]) {
    expect(hasPassed(daily('FREQ=DAILY;UNTIL=20261224'), alert, NOW, [state])).toBe(true)
  }
  const leapDay = createAllDay('2096-02-29', { rrule: 'FREQ=YEARLY' })
  expect(hasPassed(leapDay, createAllDayAlert(0, '09:00'), '2097-01-01T00:00:00Z')).toBe(false)
})

test('counts what is still to come', () => {
  const count = (item: ScheduledItem, states: OccurrenceState[] = []) =>
    countComingAlerts(
      item,
      states,
      [createRelativeAlert(10), createRelativeAlert(1440)],
      new Date(NOW),
    )
  expect(count(createItem({ start_at: '2026-12-25T05:00:00Z' }))).toBe(2)
  expect(count(createItem({ start_at: '2026-12-23T06:00:00Z' }))).toBe(1)
  expect(count(createItem({ start_at: '2026-12-22T05:00:00Z' }))).toBe(0)
  expect(count(createItem({ start_at: '2026-12-22T05:00:00Z', rrule: 'FREQ=DAILY' }))).toBe(2)
  expect(count(createItem({ start_at: '2026-12-25T05:00:00Z' }), [completed('single')])).toBe(0)
})

test('only an alert that comes at another time than before has changed', () => {
  const start_at = '2026-12-23T05:00:00Z'
  const end_at = '2026-12-23T06:00:00Z'
  const alert = createRelativeAlert(10)
  for (const rrule of [null, 'FREQ=DAILY']) {
    const before = { ...createItem({ start_at, end_at, rrule }), reminders: [alert] }
    const getChanged = (fields: Partial<ScheduledItem>, ...reminders: Reminder[]) =>
      getChangedAlerts(before, { ...before, ...fields }, reminders)
    expect(getChanged({ end_at: '2026-12-23T07:00:00Z' }, alert)).toEqual([])
    expect(getChanged({ start_at: '2026-12-23T04:00:00Z' }, alert)).toEqual([alert])
    const other = createRelativeAlert(30)
    expect(getChanged({}, alert, other)).toEqual([other])
    // Another alert for the same moment
    expect(getChanged({ start_at: '2026-12-23T05:20:00Z' }, other)).toEqual([])
  }
  const fixed = createFixedAlert('2026-12-23', '09:00', ZONE)
  const undated = { ...createItem(), reminders: [fixed] }
  expect(getChangedAlerts(undated, createAllDay('2026-12-30'), [fixed])).toEqual([])
  const allDay = { ...createAllDay('2026-12-23'), reminders: [createAllDayAlert(1, '09:00')] }
  const longer = { ...allDay, end_date: '2026-12-25' }
  expect(getChangedAlerts(allDay, longer, allDay.reminders)).toEqual([])
})

test('says what is not sent', () => {
  const describe = (...alerts: Reminder[]) => describePassedAlerts(alerts, 'event', ZONE)
  expect(describe()).toBeNull()
  expect(describe(createRelativeAlert(1440))).toBe(
    '1 day before has already passed, so it will not be sent.',
  )
  expect(describe(createRelativeAlert(0))).toBe(
    'The alert at time of event has already passed, so it will not be sent.',
  )
  expect(describe(createRelativeAlert(0), createRelativeAlert(60), createRelativeAlert(60))).toBe(
    'The alert at time of event and 1 hour before have already passed, so they will not be sent.',
  )
  expect(describe(createAllDayAlert(0, '09:00'))).toMatch(/^The alert on the day \(9:00\) has/)
  expect(describe(createFixedAlert('2026-12-23', '09:00', ZONE))).toMatch(/^Dec 23, 2026 at 9:00 has/)
})
