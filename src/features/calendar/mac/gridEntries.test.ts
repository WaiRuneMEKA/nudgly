import { expect, test } from 'vitest'
import type { VisibleItem } from '../../../data/visibleItems'
import { createGridEvents, type Entry } from './gridEntries'
import { NO_PLACE, type OpenItem } from './openItem'

const DAYS = { from: '2026-12-27', to: '2027-01-02' }
const SERIES = {
  id: 's',
  title: 'Run',
  kind: 'event',
  all_day: true,
  start_at: null,
  end_at: null,
  start_date: '2026-12-28',
  end_date: '2026-12-28',
  timezone: 'Asia/Bangkok',
  rrule: 'FREQ=DAILY;UNTIL=20261230',
  rev: 3,
  deleted_at: null,
  states: [],
} as unknown as VisibleItem
const SINGLE: VisibleItem = { ...SERIES, id: 'n', rrule: null }

const describeEvents = (
  items: VisibleItem[],
  openItem: OpenItem | null,
  canDrag?: (item: VisibleItem) => boolean,
) =>
  createGridEvents(items, 'month', DAYS, 'Asia/Bangkok', openItem, canDrag)
    .map(({ id, start, title, startEditable }) =>
      [id, (start as Date).toISOString().slice(5, 10), title, startEditable && 'moves']
        .filter(Boolean)
        .join(' '),
    )
    .sort()

const OPEN: OpenItem = {
  ...NO_PLACE,
  entryId: 's 2026-12-29',
  item: { ...SERIES, title: 'Walk', start_date: '2027-01-01', end_date: '2027-01-01' },
  aloneKey: '2026-12-29',
  isChanged: true,
}

test('of a series, only the open occurrence shows what is typed', () => {
  expect(describeEvents([SERIES], OPEN, () => false)).toEqual([
    's 2026-12-28 12-28 Run',
    's 2026-12-29 01-01 Walk',
    's 2026-12-30 12-30 Run',
  ])
  const entry = createGridEvents([SERIES], 'month', DAYS, 'Asia/Bangkok', OPEN).find(
    ({ id }) => id === OPEN.entryId,
  )?.extendedProps?.entry as Entry
  // Its circle and its sign for repeating are those of the series.
  expect(entry.occurrence.key).toBe('2026-12-29')
  expect(entry.item.rrule).toBe(SERIES.rrule)
})

test('what a lost answer has created does not show beside the open occurrence', () => {
  const rest: VisibleItem = {
    ...SERIES,
    states: [{ occurrence_key: '2026-12-29', completed_at: null, is_cancelled: true }],
  }
  expect(describeEvents([rest, SINGLE], { ...OPEN, copyId: 'n single' }, () => false)).toEqual([
    's 2026-12-28 12-28 Run',
    's 2026-12-29 01-01 Walk',
    's 2026-12-30 12-30 Run',
  ])
})

test('an open item with a repeating that was just chosen shows all occurrences', () => {
  const item = { ...SINGLE, rrule: 'FREQ=DAILY;UNTIL=20261229' }
  expect(
    describeEvents([SINGLE], { ...NO_PLACE, entryId: 'n 2026-12-28', item, isChanged: true }),
  ).toEqual(['n 2026-12-28 12-28 Run moves', 'n 2026-12-29 12-29 Run moves'])
})

test('series move too, but not what has no version yet', () => {
  expect(describeEvents([SERIES, { ...SINGLE, rev: 0 }], null)).toEqual([
    'n single 12-28 Run',
    's 2026-12-28 12-28 Run moves',
    's 2026-12-29 12-29 Run moves',
    's 2026-12-30 12-30 Run moves',
  ])
})
