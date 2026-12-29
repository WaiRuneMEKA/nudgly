import { describe, expect, test } from 'vitest'
import {
  getFirstOccurrence,
  getOccurrences,
  getOccurrencesByDate,
  getUndatedOccurrence,
  type OccurrenceState,
  type ScheduledItem,
} from './recurrence.ts'
import { cancelled, completed, createAllDay, createItem } from './testItems.ts'

const getKeys = (
  item: ScheduledItem,
  from: string,
  to: string,
  states: OccurrenceState[] = [],
) => getOccurrencesByDate(item, states, from, to).map(({ key }) => key)

const getStarts = (item: ScheduledItem, from: string, to: string) =>
  getOccurrencesByDate(item, [], from, to).map(({ time }) =>
    time.allDay ? time.startDate : time.start.toISOString(),
  )

describe('rules', () => {
  test('daily, across the end of a year', () => {
    const item = createAllDay('2026-12-30', { rrule: 'FREQ=DAILY' })
    expect(getKeys(item, '2026-12-01', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ])
  })

  test('several weekdays, from the middle of a week', () => {
    // 9 December 2026 is a Wednesday.
    const item = createAllDay('2026-12-09', { rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,SU' })
    const expected = ['2026-12-09', '2026-12-13', '2026-12-14', '2026-12-16', '2026-12-20']
    expect(getKeys(item, '2026-12-01', '2026-12-20')).toEqual(expected)
    // Another start of the range gives the same dates.
    expect(getKeys(item, '2026-12-14', '2026-12-20')).toEqual(expected.slice(2))
  })

  test('every 2 weeks counts whole weeks from Sunday', () => {
    const item = createAllDay('2026-12-09', { rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,SU' })
    const expected = [
      '2026-12-09',
      '2026-12-20',
      '2026-12-21',
      '2026-12-23',
      '2027-01-03',
      '2027-01-04',
    ]
    expect(getKeys(item, '2026-12-01', '2027-01-04')).toEqual(expected)
    expect(getKeys(item, '2026-12-10', '2026-12-19')).toEqual([])
    expect(getKeys(item, '2026-12-22', '2027-01-04')).toEqual(expected.slice(3))

    // Two series from a Monday and from the Sunday before it take turns with different weeks.
    const rrule = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU'
    expect(getKeys(createAllDay('2026-12-28', { rrule }), '2026-12-01', '2027-01-17')).toEqual([
      '2026-12-28',
      '2027-01-10',
      '2027-01-11',
    ])
    expect(getKeys(createAllDay('2026-12-27', { rrule }), '2026-12-01', '2027-01-17')).toEqual([
      '2026-12-27',
      '2026-12-28',
      '2027-01-10',
      '2027-01-11',
    ])
  })

  test('every 2 weeks can count from another weekday', () => {
    const rrule = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH'
    const item = createAllDay('2027-01-01', { rrule })
    const expected = ['2027-01-01', '2027-01-03', '2027-01-15', '2027-01-17', '2027-01-29']
    expect(getKeys(item, '2026-12-01', '2027-01-30')).toEqual(expected)
    // Another start of the range gives the same dates.
    for (const [index, date] of expected.entries()) {
      expect(getKeys(item, date, '2027-01-30')).toEqual(expected.slice(index))
    }
  })

  test('monthly on day 31 skips shorter months', () => {
    const item = createAllDay('2026-12-31', { rrule: 'FREQ=MONTHLY' })
    const expected = ['2026-12-31', '2027-01-31', '2027-03-31', '2027-05-31', '2027-07-31']
    expect(getKeys(item, '2026-01-01', '2027-07-31')).toEqual(expected)
    expect(getKeys(item, '2027-02-01', '2027-07-31')).toEqual(expected.slice(2))
  })

  test('yearly on 29 February skips other years', () => {
    const item = createAllDay('2028-02-29', { rrule: 'FREQ=YEARLY' })
    expect(getKeys(item, '2028-01-01', '2037-01-01')).toEqual([
      '2028-02-29',
      '2032-02-29',
      '2036-02-29',
    ])
    expect(getKeys(item, '2029-01-01', '2032-02-28')).toEqual([])
  })

  test('UNTIL includes the last day, also late in the evening', () => {
    const daily = { rrule: 'FREQ=DAILY;UNTIL=20261230' }
    const allDay = createAllDay('2026-12-29', daily)
    const evening = createItem({ start_at: '2026-12-29T16:59:00Z', ...daily })
    expect(getKeys(allDay, '2026-12-01', '2027-01-31')).toEqual(['2026-12-29', '2026-12-30'])
    expect(getKeys(evening, '2026-12-01', '2027-01-31')).toEqual(['2026-12-29', '2026-12-30'])
  })

  test('an old series is as fast as a new one', () => {
    const items = ['DAILY', 'WEEKLY;INTERVAL=2;BYDAY=MO', 'MONTHLY', 'YEARLY'].map((rule) =>
      // A Monday
      createAllDay('1900-01-01', { rrule: `FREQ=${rule}` }),
    )
    const start = performance.now()
    for (let i = 0; i < 100; i++) {
      for (const item of items) getKeys(item, '2026-12-01', '2027-01-31')
    }
    // A search from 1900 would take more than 10 seconds.
    expect(performance.now() - start).toBeLessThan(3000)
    expect(items.map((item) => getKeys(item, '2027-01-01', '2027-01-31').length)).toEqual([
      31, 2, 1, 1,
    ])
  })

  test('refuses a rule that the database would not accept', () => {
    const item = createAllDay('2026-12-29', { rrule: 'FREQ=SECONDLY' })
    expect(() => getKeys(item, '2026-12-01', '2026-12-31')).toThrow('Unknown repeat rule')
  })
})

test('the first occurrence that is left', () => {
  const getFirst = (item: ScheduledItem, states: OccurrenceState[] = []) =>
    getFirstOccurrence(item, states)?.key
  const daily = createAllDay('2026-12-28', { rrule: 'FREQ=DAILY' })
  expect(getFirst(daily)).toBe('2026-12-28')
  expect(getFirst(daily, [cancelled('2026-12-28'), completed('2026-12-29')])).toBe('2026-12-29')
  expect(getFirst(daily, ['2026-12-28', '2026-12-29', '2026-12-31'].map(cancelled))).toBe('2026-12-30')
  const yearly = createAllDay('2028-02-29', { rrule: 'FREQ=YEARLY' })
  expect(getFirst(yearly, ['2028-02-29', '2032-02-29'].map(cancelled))).toBe('2036-02-29')
  const ending = createAllDay('2026-12-28', { rrule: 'FREQ=DAILY;UNTIL=20261228' })
  expect(getFirst(ending, [cancelled('2026-12-28')])).toBeUndefined()
  expect(getFirst({ ...daily, deleted_at: 'x' })).toBeUndefined()
  expect(getFirst(createAllDay('2026-12-28'))).toBe('single')
  expect(getFirst(createItem())).toBeUndefined()
})

describe('local time', () => {
  test('the weekday is the one in the timezone of the item', () => {
    // Monday 06:00 in Bangkok is still Sunday in UTC.
    const item = createItem({ start_at: '2026-12-27T23:00:00Z', rrule: 'FREQ=WEEKLY;BYDAY=MO' })
    expect(getKeys(item, '2026-12-01', '2027-01-04')).toEqual(['2026-12-28', '2027-01-04'])
    expect(getStarts(item, '2026-12-01', '2027-01-04')).toEqual([
      '2026-12-27T23:00:00.000Z',
      '2027-01-03T23:00:00.000Z',
    ])
  })

  test('the local time stays the same when the clocks change', () => {
    const item = createItem({
      start_at: '2026-03-07T14:00:00Z',
      timezone: 'America/New_York',
      rrule: 'FREQ=DAILY',
    })
    expect(getStarts(item, '2026-03-07', '2026-03-08')).toEqual([
      '2026-03-07T14:00:00.000Z',
      '2026-03-08T13:00:00.000Z',
    ])
  })

  test('a skipped time moves forward on that day only', () => {
    const item = createItem({
      start_at: '2026-03-07T07:30:00Z',
      timezone: 'America/New_York',
      rrule: 'FREQ=DAILY',
    })
    expect(getStarts(item, '2026-03-07', '2026-03-09')).toEqual([
      '2026-03-07T07:30:00.000Z', // 02:30
      '2026-03-08T07:30:00.000Z', // 03:30
      '2026-03-09T06:30:00.000Z', // 02:30
    ])
    expect(getKeys(item, '2026-03-08', '2026-03-08')).toEqual(['2026-03-08'])
  })

  test('of two equal times the first counts, but the stored start is exact', () => {
    const create = (start: string) =>
      createItem({ start_at: start, timezone: 'America/New_York', rrule: 'FREQ=DAILY' })
    expect(getStarts(create('2026-10-31T05:30:00Z'), '2026-11-01', '2026-11-01')).toEqual([
      '2026-11-01T05:30:00.000Z',
    ])
    expect(getStarts(create('2026-11-01T06:30:00Z'), '2026-11-01', '2026-11-01')).toEqual([
      '2026-11-01T06:30:00.000Z',
    ])
  })

  test('an event keeps its duration', () => {
    const [occurrence] = getOccurrencesByDate(
      createItem({
        kind: 'event',
        start_at: '2026-12-28T15:00:00Z',
        end_at: '2026-12-28T18:30:00Z',
        rrule: 'FREQ=DAILY',
      }),
      [],
      '2026-12-29',
      '2026-12-29',
    )
    expect(occurrence?.time).toEqual({
      allDay: false,
      start: new Date('2026-12-29T15:00:00Z'),
      end: new Date('2026-12-29T18:30:00Z'),
    })
  })
})

describe('states', () => {
  const item = createAllDay('2026-12-28', { rrule: 'FREQ=DAILY' })

  test('cancelled occurrences are left out and completed ones are marked', () => {
    const occurrences = getOccurrencesByDate(
      item,
      [cancelled('2026-12-29'), completed('2026-12-30')],
      '2026-12-28',
      '2026-12-30',
    )
    expect(occurrences.map(({ key, completedAt }) => [key, completedAt !== null])).toEqual([
      ['2026-12-28', false],
      ['2026-12-30', true],
    ])
  })

  test('states that belong to no occurrence are ignored', () => {
    // Ending a series keeps the later states, see delete_occurrence in supabase/migrations.
    const ended = createAllDay('2026-12-28', { rrule: 'FREQ=DAILY;UNTIL=20261229' })
    const states = [completed('2026-12-30'), cancelled('2026-12-31'), completed('single')]
    expect(getOccurrencesByDate(ended, states, '2026-12-01', '2027-01-31')).toEqual(
      getOccurrencesByDate(ended, [], '2026-12-01', '2027-01-31'),
    )
  })

  test('an item that does not repeat uses the key "single"', () => {
    const single = createAllDay('2026-12-28')
    expect(getKeys(single, '2026-12-28', '2026-12-28')).toEqual(['single'])
    expect(getKeys(single, '2026-12-29', '2026-12-31')).toEqual([])
    expect(getOccurrencesByDate(single, [completed('single')], '2026-12-28', '2026-12-28')).toEqual([
      expect.objectContaining({ completedAt: completed('single').completed_at }),
    ])
  })

  test('an event is never completed', () => {
    const [event] = getOccurrencesByDate(
      createAllDay('2026-12-28', { kind: 'event' }),
      [completed('single')],
      '2026-12-28',
      '2026-12-28',
    )
    expect(event?.completedAt).toBeNull()
  })

  test('a deleted item and a task without a date have no dated occurrences', () => {
    const deleted = { ...item, deleted_at: '2026-12-28T00:00:00Z' }
    expect(getKeys(deleted, '2026-12-01', '2027-01-31')).toEqual([])
    expect(getKeys(createItem(), '0000-01-01', '9999-12-31')).toEqual([])
    expect(getUndatedOccurrence(createItem(), [])).toEqual({
      key: 'single',
      time: null,
      completedAt: null,
    })
    expect(getUndatedOccurrence(item, [])).toBeNull()
    expect(getUndatedOccurrence(createItem({ deleted_at: '2026-12-28T00:00:00Z' }), [])).toBeNull()
  })
})

describe('getOccurrences', () => {
  const getVisible = (item: ScheduledItem, from: string, to: string, timezone = 'Asia/Bangkok') =>
    getOccurrences(item, [], { from, to, timezone }).map(({ key }) => key)

  test('shows all-day items of several days on each of them', () => {
    const trip = createAllDay('2026-12-30', { kind: 'event', end_date: '2027-01-02' })
    expect(getVisible(trip, '2026-12-28', '2026-12-29')).toEqual([])
    expect(getVisible(trip, '2026-12-28', '2026-12-30')).toEqual(['single'])
    expect(getVisible(trip, '2027-01-02', '2027-01-02')).toEqual(['single'])
    expect(getVisible(trip, '2027-01-03', '2027-01-05')).toEqual([])
    const [occurrence] = getOccurrences({ ...trip, rrule: 'FREQ=MONTHLY' }, [], {
      from: '2027-02-01',
      to: '2027-02-01',
      timezone: 'Asia/Bangkok',
    })
    expect(occurrence).toMatchObject({
      key: '2027-01-30',
      time: { allDay: true, startDate: '2027-01-30', endDate: '2027-02-02' },
    })
  })

  test('shows an event past midnight on both days, but not when it ends at midnight', () => {
    const create = (end_at: string) =>
      createItem({ kind: 'event', start_at: '2026-12-28T16:00:00Z', end_at, rrule: 'FREQ=DAILY' })
    const past = create('2026-12-28T18:00:00Z')
    expect(getVisible(past, '2026-12-28', '2026-12-28')).toEqual(['2026-12-28'])
    expect(getVisible(past, '2026-12-29', '2026-12-29')).toEqual(['2026-12-28', '2026-12-29'])
    const until = create('2026-12-28T17:00:00Z')
    expect(getVisible(until, '2026-12-29', '2026-12-29')).toEqual(['2026-12-29'])
  })

  test('items at the very edge of the days are found in the most distant timezones', () => {
    // Midnight of 28 December at UTC+14, and one minute before 29 December at UTC-11
    const first = createItem({ start_at: '2026-12-27T10:00:00Z' })
    const last = createItem({ start_at: '2026-12-29T10:59:00Z' })
    expect(getVisible(first, '2026-12-28', '2026-12-28', 'Pacific/Kiritimati')).toEqual(['single'])
    expect(getVisible(last, '2026-12-28', '2026-12-28', 'Pacific/Pago_Pago')).toEqual(['single'])
    const old = createItem({ start_at: '2020-01-01T03:00:00Z', rrule: 'FREQ=DAILY' })
    expect(getVisible(old, '2026-12-28', '2026-12-28')).toEqual(['2026-12-28'])
  })

  test('a task at midnight belongs to the day that starts', () => {
    const item = createItem({ start_at: '2026-12-28T17:00:00Z' })
    expect(getVisible(item, '2026-12-28', '2026-12-28')).toEqual([])
    expect(getVisible(item, '2026-12-29', '2026-12-29')).toEqual(['single'])
  })

  test('uses the timezone of the screen for the days and that of the item for the key', () => {
    const item = createItem({ start_at: '2026-12-28T01:00:00Z', rrule: 'FREQ=DAILY' })
    // 08:00 on 28 December in Bangkok is 17:00 on 27 December in Los Angeles.
    expect(getVisible(item, '2026-12-27', '2026-12-27', 'America/Los_Angeles')).toEqual([
      '2026-12-28',
    ])
    expect(getVisible(item, '2026-12-29', '2026-12-29', 'Pacific/Kiritimati')).toEqual([
      '2026-12-29',
    ])
  })
})
