import { expect, test } from 'vitest'
import {
  convertAlerts,
  createAllDayAlert,
  createFixedAlert,
  createRelativeAlert,
  getAlertLabel,
  getAlertTitle,
  getDefaultAlerts,
  getFittingAlerts,
  uniqueAlerts,
  readFixedAlert,
  sortAlerts,
} from './alertChoices'
import { createSchedule } from './schedule'

const ZONE = 'Asia/Bangkok'
const event = createSchedule('event', '2026-12-29', new Date('2026-12-23T05:00:00Z'), ZONE)

test('default alerts of an item with a time', () => {
  expect(getDefaultAlerts([1440, 120, 120], 'timed', '09:00:00')).toEqual([
    createRelativeAlert(120),
    createRelativeAlert(1440),
  ])
})

test('default alerts of an all-day item are whole days before, each one once', () => {
  expect(getDefaultAlerts([10080, 1440, 1500, 60, 0], 'all-day', '09:00:00')).toEqual([
    createAllDayAlert(0, '09:00'),
    createAllDayAlert(1, '09:00'),
    createAllDayAlert(7, '09:00'),
  ])
  expect(getDefaultAlerts([40320], 'all-day', '08:30')[0]).toMatchObject({
    days_before: 28,
    at_time: '08:30',
  })
})

test('a task without a date has no default alerts', () => {
  expect(getDefaultAlerts([60], 'undated', '09:00')).toEqual([])
})

test('only alerts that fit the schedule are shown', () => {
  const fixed = createFixedAlert('2026-12-24', '08:15', ZONE)
  const alerts = [createRelativeAlert(5), createAllDayAlert(1, '09:00'), fixed]
  expect(getFittingAlerts(alerts, event, false)).toEqual([createRelativeAlert(5), fixed])
  expect(getFittingAlerts(alerts, { ...event, allDay: true }, false)).toEqual([
    createAllDayAlert(1, '09:00'),
    fixed,
  ])
  expect(getFittingAlerts(alerts, { ...event, kind: 'task', hasDate: false }, false)).toEqual([fixed])
  // What repeats has no single moment.
  expect(getFittingAlerts(alerts, event, true)).toEqual([createRelativeAlert(5)])
  // The database writes the same moment in another way.
  const stored = { ...fixed, remind_at: '2026-12-24T01:15:00+00:00' }
  // Both stay while the user turns the wheel of one past the other.
  expect(getFittingAlerts([fixed, stored], event, false)).toHaveLength(2)
  expect(uniqueAlerts([fixed, stored])).toHaveLength(1)
})

test('alerts follow a change between all-day and a time', () => {
  const fixed = createFixedAlert('2026-12-24', '08:15', ZONE)
  expect(
    convertAlerts([createRelativeAlert(15), createRelativeAlert(2880), fixed], true, '09:00'),
  ).toEqual([createAllDayAlert(0, '09:00'), createAllDayAlert(2, '09:00'), fixed])
  expect(convertAlerts([createAllDayAlert(1, '08:00')], false, '09:00')).toEqual([
    createRelativeAlert(1440),
  ])
})

test('a fixed alert is a time on the clock of the device', () => {
  const alert = createFixedAlert('2026-12-24', '06:15', ZONE)
  expect(alert.remind_at).toBe('2026-12-23T23:15:00.000Z')
  expect(readFixedAlert(alert, ZONE)).toEqual({ date: '2026-12-24', time: '06:15' })
})

test('sorts by distance', () => {
  const alerts = [createRelativeAlert(1440), createRelativeAlert(0), createRelativeAlert(120)]
  expect(sortAlerts(alerts).map(({ minutes_before }) => minutes_before)).toEqual([0, 120, 1440])
})

test.each([
  [createRelativeAlert(0), 'At time of event'],
  [createRelativeAlert(1), '1 minute before'],
  [createRelativeAlert(90), '1 hour 30 minutes before'],
  [createRelativeAlert(120), '2 hours before'],
  [createRelativeAlert(1440), '1 day before'],
  [createRelativeAlert(10080), '1 week before'],
  [createRelativeAlert(11520), '8 days before'],
  [createAllDayAlert(0, '09:00:00'), 'On the day (9:00)'],
  [createAllDayAlert(3, '17:30'), '3 days before (17:30)'],
  [createAllDayAlert(7, '09:00'), '1 week before (9:00)'],
  [createFixedAlert('2026-12-24', '06:15', ZONE), 'Dec 24, 2026 at 6:15'],
])('%j is called %s', (alert, label) => {
  expect(getAlertLabel(alert, 'event', ZONE)).toBe(label)
})

test('names', () => {
  expect(getAlertLabel(createRelativeAlert(0), 'task', ZONE)).toBe('At due time')
  expect([0, 1, 9].map(getAlertTitle)).toEqual(['Alert', 'Second Alert', 'Tenth Alert'])
})
