import { expect, test } from 'vitest'
import { searchItems, type SearchableItem } from './search'

const ZONE = 'Asia/Bangkok'
const TODAY = '2026-12-23'

function item(
  title: string,
  date: string | null,
  change: Partial<SearchableItem> = {},
): SearchableItem {
  return {
    id: title,
    title,
    notes: '',
    course: '',
    location: '',
    states: [],
    kind: 'task',
    all_day: date !== null,
    start_at: null,
    end_at: null,
    start_date: date,
    end_date: date,
    timezone: ZONE,
    rrule: null,
    deleted_at: null,
    ...change,
  }
}

const search = (items: SearchableItem[], query: string) => {
  const result = searchItems(items, query, TODAY, ZONE)
  return (
    result && {
      upcoming: result.upcoming.map(({ date, entries }) => [
        date,
        ...entries.map((e) => e.item.title),
      ]),
      undated: result.undated.map((found) => found.item.title),
      past: result.past.map(({ date, entries }) => [date, ...entries.map((e) => e.item.title)]),
    }
  )
}
const count = (items: SearchableItem[], query: string) => {
  const result = search(items, query)
  return result && result.upcoming.length + result.undated.length + result.past.length
}

test('looks in the title, the notes, the course and the location, whatever the case', () => {
  const items = [
    item('Essay', TODAY),
    item('b', TODAY, { notes: 'about an ESSAY' }),
    item('c', null, { course: 'Essays 101' }),
    item('d', null, { location: 'Essay room' }),
    item('e', TODAY),
  ]
  expect(search(items, ' essay ')).toEqual({
    upcoming: [[TODAY, 'b', 'Essay']],
    undated: ['c', 'd'],
    past: [],
  })
  expect(count(items, 'room ESSAY')).toBe(1)
  expect(count(items, 'nothing')).toBe(0)
  expect(search(items, '  ')).toBeNull()
})

test('works for Thai, also with the other spelling of am', () => {
  const items = [item('ส่งการบ้านวิชาชีววิทยา', TODAY), item('ทำรายงาน', null)]
  expect(count(items, 'การบ้าน')).toBe(1)
  expect(count(items, 'ทํา')).toBe(1)
})

test('the days closest to today come first', () => {
  const items = [
    item('x1', '2026-12-01'),
    item('x2', '2026-12-22'),
    item('x3', TODAY),
    item('x4', '2027-01-05'),
    item('x5', null),
    // Not over yet
    item('x6', '2026-12-20', { kind: 'event', end_date: '2026-12-24' }),
  ]
  expect(search(items, 'x')).toEqual({
    upcoming: [
      ['2026-12-20', 'x6'],
      [TODAY, 'x3'],
      ['2027-01-05', 'x4'],
    ],
    undated: ['x5'],
    past: [
      ['2026-12-22', 'x2'],
      ['2026-12-01', 'x1'],
    ],
  })
})

test('a series shows its next occurrence, or its last one', () => {
  expect(search([item('x', '2024-02-29', { rrule: 'FREQ=YEARLY' })], 'x')?.upcoming).toEqual([
    ['2028-02-29', 'x'],
  ])
  expect(
    search([item('x', '2026-12-01', { rrule: 'FREQ=DAILY;UNTIL=20261210' })], 'x')?.past,
  ).toEqual([['2026-12-10', 'x']])
})

test('includes completed tasks', () => {
  const states = [
    { occurrence_key: 'single', completed_at: '2026-12-01T00:00:00Z', is_cancelled: false },
  ]
  expect(count([item('x', null, { states }), item('xy', TODAY, { states })], 'x')).toBe(2)
})
