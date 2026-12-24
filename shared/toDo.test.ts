import { expect, test } from 'vitest'
import type { OccurrenceState, ScheduledItem } from './recurrence.ts'
import { cancelled, completed, createAllDay, createItem } from './testItems.ts'
import { getToDoOccurrences } from './toDo.ts'

const NOW = new Date('2026-12-23T12:00:00+07:00')

const getKeys = (item: ScheduledItem, states: OccurrenceState[] = [], now = NOW) =>
  getToDoOccurrences(item, states, now, 'Asia/Bangkok').map(({ key }) => key)

test('a task that does not repeat stays until it is completed', () => {
  for (const item of [createItem(), createAllDay('2020-01-01'), createAllDay('2099-01-01')]) {
    expect(getKeys(item)).toEqual(['single'])
    expect(getKeys(item, [completed('single')])).toEqual([])
    expect(getKeys({ ...item, deleted_at: '2026-12-01T00:00:00Z' })).toEqual([])
  }
})

test('events are not on the list', () => {
  expect(getKeys(createAllDay('2026-12-24', { kind: 'event' }))).toEqual([])
})

test('a series shows its open occurrences and the next one', () => {
  const item = createAllDay('2026-12-01', { rrule: 'FREQ=WEEKLY;BYDAY=TU' })
  expect(getKeys(item)).toEqual([
    '2026-12-01',
    '2026-12-08',
    '2026-12-15',
    '2026-12-22',
    '2026-12-29',
  ])
  expect(getKeys(item, [completed('2026-12-01'), cancelled('2026-12-08'), completed('2026-12-15')])).toEqual(
    ['2026-12-22', '2026-12-29'],
  )
})

test('the next one is the next open one', () => {
  const item = createAllDay('2026-12-23', { rrule: 'FREQ=DAILY' })
  expect(getKeys(item)).toEqual(['2026-12-23'])
  expect(getKeys(item, [completed('2026-12-23'), cancelled('2026-12-24')])).toEqual(['2026-12-25'])
  const states = Array.from({ length: 60 }, (_, day) =>
    completed(new Date(Date.UTC(2026, 11, 23 + day)).toISOString().slice(0, 10)),
  )
  expect(getKeys(item, states)).toEqual(['2027-02-21'])
})

test('goes back 90 days', () => {
  const item = createAllDay('2020-01-01', { rrule: 'FREQ=DAILY' })
  const keys = getKeys(item)
  expect(keys[0]).toBe('2026-09-24')
  expect(keys.slice(-2)).toEqual(['2026-12-22', '2026-12-23'])
  expect(keys).toHaveLength(91)
})

test('finds a next occurrence that is years away', () => {
  const item = createAllDay('2096-02-29', { rrule: 'FREQ=YEARLY' })
  expect(getKeys(item)).toEqual(['2096-02-29'])
  // 2100 is not a leap year.
  expect(getKeys(item, [completed('2096-02-29')], new Date('2096-03-01T12:00:00+07:00'))).toEqual([
    '2104-02-29',
  ])
})

test('a series that has ended shows only what is open', () => {
  const item = createAllDay('2026-12-21', { rrule: 'FREQ=DAILY;UNTIL=20261222' })
  expect(getKeys(item)).toEqual(['2026-12-21', '2026-12-22'])
  expect(getKeys(item, [completed('2026-12-21'), completed('2026-12-22')])).toEqual([])
  expect(getKeys(item, [completed('2026-12-23'), cancelled('2026-12-24')])).toEqual([
    '2026-12-21',
    '2026-12-22',
  ])
})

test('the time decides whether an occurrence of today is overdue', () => {
  const item = createItem({ start_at: '2026-12-22T04:59:00Z', rrule: 'FREQ=DAILY' })
  expect(getKeys(item)).toEqual(['2026-12-22', '2026-12-23', '2026-12-24'])
  expect(getKeys(item, [], new Date('2026-12-23T11:59:00+07:00'))).toEqual([
    '2026-12-22',
    '2026-12-23',
  ])
})
