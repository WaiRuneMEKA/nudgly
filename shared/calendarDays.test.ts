import { tzOffset } from '@date-fns/tz'
import { describe, expect, test, vi } from 'vitest'
import { getDayEntries, type CalendarItem } from './calendarDays.ts'
import type { ScheduledItem } from './recurrence.ts'
import { cancelled, completed, createAllDay, createItem } from './testItems.ts'

vi.mock('@date-fns/tz', { spy: true })

const BANGKOK = 'Asia/Bangkok'

const named = (title: string, item: ScheduledItem, states: CalendarItem['states'] = []) => ({
  ...item,
  id: title,
  title,
  states,
})

const event = (title: string, start: string, end: string, fields: Partial<ScheduledItem> = {}) =>
  named(title, createItem({ kind: 'event', start_at: start, end_at: end, ...fields }))

/** Such as { "2026-12-28": ["Trip all-day", "Class 540-600"] } */
function getDays(items: CalendarItem[], from: string, to = from, timezone = BANGKOK) {
  const entries = getDayEntries(items, { from, to, timezone })
  return Object.fromEntries(
    [...entries].map(([date, list]) => [
      date,
      list.map(({ item, isAllDay, start, end }) =>
        isAllDay ? `${item.title} all-day` : `${item.title} ${start}-${end ?? ''}`,
      ),
    ]),
  )
}

test('all-day entries come first, then the others by start, end and title', () => {
  const items = [
    event('Late', '2026-12-28T13:00:00Z', '2026-12-28T14:00:00Z'),
    event('B', '2026-12-28T02:00:00Z', '2026-12-28T03:00:00Z'),
    event('A', '2026-12-28T02:00:00Z', '2026-12-28T03:00:00Z'),
    event('Short', '2026-12-28T02:00:00Z', '2026-12-28T02:30:00Z'),
    named('Task', createItem({ start_at: '2026-12-28T02:00:00Z' })),
    named('Holiday', createAllDay('2026-12-28', { kind: 'event' })),
  ]
  expect(getDays(items, '2026-12-28')).toEqual({
    '2026-12-28': [
      'Holiday all-day',
      'Task 540-',
      'Short 540-570',
      'A 540-600',
      'B 540-600',
      'Late 1200-1260',
    ],
  })
})

describe('several days', () => {
  test('an all-day item is on each of its days that are visible', () => {
    const trip = named(
      'Trip',
      createAllDay('2026-12-30', { kind: 'event', end_date: '2027-01-02' }),
    )
    expect(Object.keys(getDays([trip], '2026-12-01', '2026-12-31'))).toEqual([
      '2026-12-30',
      '2026-12-31',
    ])
    const [first, , , last] = [
      ...getDayEntries([trip], {
        from: '2026-12-30',
        to: '2027-01-03',
        timezone: BANGKOK,
      }).values(),
    ].flat()
    expect(first).toMatchObject({ startsBefore: false, endsAfter: true })
    expect(last).toMatchObject({ startsBefore: true, endsAfter: false })
  })

  test('an event past midnight is split at midnight', () => {
    const night = event('Night', '2026-12-28T16:00:00Z', '2026-12-28T18:30:00Z')
    expect(getDays([night], '2026-12-28', '2026-12-29')).toEqual({
      '2026-12-28': ['Night 1380-1440'],
      '2026-12-29': ['Night 0-90'],
    })
    // The same when only the second day is visible
    expect(getDays([night], '2026-12-29')).toEqual({
      '2026-12-29': ['Night 0-90'],
    })
  })

  test('an event until midnight stays on its day', () => {
    const late = event('Late', '2026-12-28T16:00:00Z', '2026-12-28T17:00:00Z')
    expect(getDays([late], '2026-12-28', '2026-12-29')).toEqual({
      '2026-12-28': ['Late 1380-1440'],
    })
  })

  test('the days in the middle of a long event are covered completely', () => {
    const camp = event('Camp', '2026-12-28T02:00:00Z', '2026-12-30T05:00:00Z')
    expect(getDays([camp], '2026-12-28', '2026-12-31')).toEqual({
      '2026-12-28': ['Camp 540-1440'],
      '2026-12-29': ['Camp all-day'],
      '2026-12-30': ['Camp 0-720'],
    })
  })
})

describe('timezone of the screen', () => {
  test('moves times to another day, but never all-day dates', () => {
    const items = [
      event('Class', '2026-12-28T01:00:00Z', '2026-12-28T02:00:00Z'),
      named('Holiday', createAllDay('2026-12-28', { kind: 'event' })),
    ]
    expect(getDays(items, '2026-12-27', '2026-12-28', 'America/Los_Angeles')).toEqual({
      '2026-12-27': ['Class 1020-1080'],
      '2026-12-28': ['Holiday all-day'],
    })
  })

  test('an event while the clocks go back does not end before it starts', () => {
    // New York, 1 November 2026: 01:45 before the change until 01:15 after it
    const odd = event('Odd', '2026-11-01T05:45:00Z', '2026-11-01T06:15:00Z')
    expect(getDays([odd], '2026-11-01', '2026-11-01', 'America/New_York')).toEqual({
      '2026-11-01': ['Odd 105-105'],
    })
  })
})

test('repeats, with their own states', () => {
  const item = named('Daily', createAllDay('2026-12-28', { rrule: 'FREQ=DAILY' }), [
    completed('2026-12-29'),
    cancelled('2026-12-30'),
  ])
  const days = getDayEntries([item], {
    from: '2026-12-28',
    to: '2026-12-31',
    timezone: BANGKOK,
  })
  expect(
    [...days].map(([date, [entry]]) => [date, entry?.id, entry?.occurrence.completedAt]),
  ).toEqual([
    ['2026-12-28', 'Daily 2026-12-28', null],
    ['2026-12-29', 'Daily 2026-12-29', completed('').completed_at],
    ['2026-12-31', 'Daily 2026-12-31', null],
  ])
})

test('a month of thousands of items does not calculate with timezones for each of them', () => {
  vi.mocked(tzOffset).mockClear()
  const items = Array.from({ length: 3000 }, (_, index) => {
    const start = Date.UTC(2025, 0, 1, 3) + index * 6 * 3_600_000
    return event(String(index), new Date(start).toISOString(), new Date(start + 1).toISOString())
  })
  const entries = getDayEntries(items, { from: '2026-02-01', to: '2026-02-28', timezone: BANGKOK })
  expect(entries.get('2026-02-10')).toHaveLength(4)
  // About 120 items are near this month.
  expect(vi.mocked(tzOffset).mock.calls.length).toBeLessThan(500)
})

test('a series that changes is calculated again', () => {
  const series = event('Class', '2026-12-28T02:00:00Z', '2026-12-28T03:00:00Z', {
    rrule: 'FREQ=DAILY',
  })
  const before = getDays([series], '2026-12-29')
  expect(getDays([series], '2026-12-29')).toEqual(before)
  expect(getDays([{ ...series, states: [cancelled('2026-12-29')] }], '2026-12-29')).not.toEqual(
    before,
  )
  expect(getDays([series], '2026-12-30')).toEqual({ '2026-12-30': ['Class 540-600'] })
})

describe('the days of a list that is known already', () => {
  const items = [
    event('Night', '2026-11-30T16:00:00Z', '2026-11-30T18:30:00Z'),
    named('Trip', createAllDay('2026-11-28', { kind: 'event', end_date: '2027-01-03' })),
    named('Holiday', createAllDay('2026-12-25', { kind: 'event' })),
    event('Camp', '2026-10-20T02:00:00Z', '2027-01-02T05:00:00Z'),
    event('Class', '2026-09-01T02:00:00Z', '2026-09-01T03:00:00Z', {
      rrule: 'FREQ=WEEKLY;BYDAY=TU',
    }),
    named('Overdue', createItem({ start_at: '2026-10-05T02:00:00Z' })),
    named('Done', createItem({ start_at: '2026-12-05T02:00:00Z' }), [completed('single')]),
    named('Undated', createItem({ start_at: null })),
    named('Deleted', createItem({ start_at: '2026-12-05T02:00:00Z', deleted_at: '2026-12-01' })),
  ]
  const MONTHS = [
    ['2026-09-01', '2026-09-30'],
    ['2026-10-01', '2026-10-31'],
    ['2026-11-01', '2026-11-30'],
    ['2026-12-01', '2026-12-31'],
    ['2027-01-01', '2027-01-31'],
  ] as const
  const TIMEZONES = [BANGKOK, 'America/Los_Angeles', 'Pacific/Kiritimati']

  test('are the same as those of each item alone', () => {
    for (const timezone of TIMEZONES) {
      for (const [from, to] of MONTHS) {
        // A new list for each item, so that nothing is known
        const alone: Record<string, string[]> = {}
        for (const item of items) {
          for (const [date, list] of Object.entries(getDays([item], from, to, timezone))) {
            ;(alone[date] ??= []).push(...list)
          }
        }
        const together = getDays(items, from, to, timezone)
        const sort = (days: Record<string, string[]>) =>
          Object.fromEntries(Object.entries(days).map(([date, list]) => [date, [...list].sort()]))
        expect(sort(together)).toEqual(sort(alone))
        expect(getDays(items, from, to, timezone)).toEqual(together)
        expect(getDays([...items], from, to, timezone)).toEqual(together)
      }
    }
  })

  test('are on both sides of the end of a month', () => {
    expect(getDays(items, '2026-11-30')['2026-11-30']).toEqual([
      'Camp all-day',
      'Trip all-day',
      'Night 1380-1440',
    ])
    expect(getDays(items, '2026-12-01')['2026-12-01']).toEqual([
      'Camp all-day',
      'Trip all-day',
      'Night 0-90',
      'Class 540-600',
    ])
  })

  test('are not calculated twice, but again for another list', () => {
    const days = { from: '2026-12-01', to: '2026-12-31', timezone: BANGKOK }
    const first = getDayEntries(items, days)
    expect(getDayEntries(items, { ...days })).toBe(first)
    expect(getDayEntries(items, { ...days, timezone: 'UTC' })).not.toBe(first)
    const changed = items.filter(({ title }) => title !== 'Holiday')
    expect(getDays(changed, '2026-12-25')['2026-12-25']).toEqual(['Camp all-day', 'Trip all-day'])
    expect(getDays(items, '2026-12-25')['2026-12-25']).toContain('Holiday all-day')
  })

  test('are read from the items only once', () => {
    let reads = 0
    const item = event('Far', '2020-01-01T02:00:00Z', '2020-01-01T03:00:00Z')
    const list = Array.from({ length: 10 }, () => ({
      ...item,
      get start_at() {
        reads++
        return item.start_at
      },
    }))
    for (const [from, to] of MONTHS) getDays(list, from, to)
    expect(reads).toBe(10)
  })
})
