import { expect, test } from 'vitest'
import { dragItem, getBlock, type Block, type Grid } from './calendarBlocks.ts'
import { getOccurrences, type ScheduledItem } from './recurrence.ts'
import { createAllDay, createItem } from './testItems.ts'

const BANGKOK = 'Asia/Bangkok'
const NEW_YORK = 'America/New_York'
const NOW = new Date('2026-12-23T05:00:00Z')
/** What a clock shows, such as "2026-12-29 09:00". */
const at = (text: string) => Date.parse(`${text.replace(' ', 'T')}Z`)

const createEvent = (start_at: string, end_at: string, fields: Partial<ScheduledItem> = {}) =>
  createItem({ kind: 'event', start_at, end_at, ...fields })
const EXAM = createEvent('2026-12-29T09:00:00+07:00', '2026-12-29T10:30:00+07:00')

function read(item: ScheduledItem, grid: Grid, timezone = BANGKOK): Block {
  const [occurrence] = getOccurrences(item, [], {
    from: '2026-01-01',
    to: '2027-12-31',
    timezone,
  })
  if (!occurrence) throw new Error('No occurrence')
  return getBlock(occurrence.time, grid, timezone)
}

/** Drags so that the edge, or the start, is at that time. */
function drag(
  item: ScheduledItem,
  edge: 'start' | 'end' | null,
  to: string,
  options: { grid?: Grid; timezone?: string; allDay?: boolean } = {},
) {
  const { grid = 'timeline', timezone = BANGKOK, allDay } = options
  const before = read(item, grid, timezone)
  const after = { ...before, allDay: allDay ?? before.allDay }
  if (edge !== 'end') after.start = at(to)
  if (edge === 'end') after.end = at(to)
  if (edge === null) after.end = after.start + (before.end - before.start)
  return dragItem(item, { before, after, edge }, NOW, timezone)
}
const instant = (text: string) => new Date(text).toISOString()

test('whole days end with the midnight after the last one', () => {
  const trip = createAllDay('2026-12-29', {
    kind: 'event',
    end_date: '2026-12-31',
  })
  expect(read(trip, 'month')).toEqual({
    start: at('2026-12-29'),
    end: at('2027-01-01'),
    allDay: true,
  })
})

test('a task gets some room, but not on the next day', () => {
  const task = (time: string) => createItem({ start_at: `2026-12-29T${time}:00+07:00` })
  expect(read(task('14:00'), 'timeline').end).toBe(at('2026-12-29 14:30'))
  expect(read(task('23:45'), 'timeline').end).toBe(at('2026-12-30'))
})

test('an event of a day or more is among the whole days of the timeline', () => {
  const camp = createEvent('2026-12-29T18:00:00+07:00', '2026-12-31T09:00:00+07:00')
  expect(read(camp, 'timeline')).toEqual({
    start: at('2026-12-29'),
    end: at('2027-01-01'),
    allDay: true,
  })
  expect(read(camp, 'month').allDay).toBe(false)
  const night = createEvent('2026-12-29T22:00:00+07:00', '2026-12-30T06:00:00+07:00')
  expect(read(night, 'timeline').allDay).toBe(false)
})

test('a move keeps the length', () => {
  expect(drag(EXAM, null, '2026-12-30 13:15')).toEqual({
    all_day: false,
    start_at: instant('2026-12-30T13:15+07:00'),
    end_at: instant('2026-12-30T14:45+07:00'),
    start_date: null,
    end_date: null,
    timezone: BANGKOK,
  })
})

test('a move in the month keeps the time of the day', () => {
  expect(drag(EXAM, null, '2027-01-05 09:00', { grid: 'month' })).toMatchObject({
    start_at: instant('2027-01-05T09:00+07:00'),
    end_at: instant('2027-01-05T10:30+07:00'),
  })
})

test('an edge changes only its own time', () => {
  const exact = { ...EXAM, start_at: '2026-12-29T09:00:20+07:00' }
  expect(drag(exact, 'end', '2026-12-29 11:15')).toMatchObject({
    start_at: '2026-12-29T09:00:20+07:00',
    end_at: instant('2026-12-29T11:15+07:00'),
  })
  expect(drag(EXAM, 'start', '2026-12-29 08:45')).toMatchObject({
    start_at: instant('2026-12-29T08:45+07:00'),
    end_at: EXAM.end_at,
  })
  expect(drag(EXAM, 'end', '2026-12-29 09:00')).toBeNull()
})

test('whole days move and stretch by days', () => {
  const trip = createAllDay('2026-12-29', {
    kind: 'event',
    end_date: '2026-12-30',
  })
  expect(drag(trip, null, '2027-01-04')).toMatchObject({
    start_date: '2027-01-04',
    end_date: '2027-01-05',
  })
  expect(drag(trip, 'end', '2027-01-02')).toMatchObject({
    start_date: '2026-12-29',
    end_date: '2027-01-01',
  })
  expect(drag(trip, 'start', '2026-12-28')).toMatchObject({
    start_date: '2026-12-28',
    end_date: '2026-12-30',
  })
  expect(drag(trip, 'end', '2026-12-29')).toBeNull()
})

test('between the hours and the whole days', () => {
  expect(drag(EXAM, null, '2026-12-31', { allDay: true })).toEqual({
    all_day: true,
    start_at: null,
    end_at: null,
    start_date: '2026-12-31',
    end_date: '2026-12-31',
    timezone: BANGKOK,
  })
  const trip = createAllDay('2026-12-29', {
    kind: 'event',
    end_date: '2026-12-30',
  })
  expect(drag(trip, null, '2026-12-30 23:30', { allDay: false })).toMatchObject({
    all_day: false,
    start_at: instant('2026-12-30T23:30+07:00'),
    end_at: instant('2026-12-31T00:30+07:00'),
    end_date: null,
  })
})

test('a long event keeps its times among the whole days', () => {
  const camp = createEvent('2026-12-29T18:00:00+07:00', '2026-12-31T09:00:00+07:00')
  expect(drag(camp, null, '2026-12-28')).toMatchObject({
    all_day: false,
    start_at: instant('2026-12-28T18:00+07:00'),
    end_at: instant('2026-12-30T09:00+07:00'),
  })
  expect(drag(camp, null, '2026-12-28 08:00', { allDay: false })).toMatchObject({
    start_at: instant('2026-12-28T08:00+07:00'),
    end_at: instant('2026-12-29T23:00+07:00'),
  })
})

test('a task moves, also to a whole day, but has no edges', () => {
  const task = createItem({ start_at: '2026-12-29T14:00:00+07:00' })
  expect(drag(task, null, '2026-12-29 16:00')).toMatchObject({
    start_at: instant('2026-12-29T16:00+07:00'),
    end_at: null,
  })
  expect(drag(task, null, '2026-12-30', { allDay: true })).toMatchObject({
    start_at: null,
    start_date: '2026-12-30',
    end_date: '2026-12-30',
  })
  expect(drag(task, 'end', '2026-12-29 16:00')).toBeNull()
})

test('nothing changes when it comes back to its place, and series stay', () => {
  expect(drag(EXAM, null, '2026-12-29 09:00')).toBeNull()
  const before = read(EXAM, 'month')
  const series = { ...EXAM, rrule: 'FREQ=DAILY' }
  expect(
    dragItem(series, { before, after: { ...before, start: 0 }, edge: null }, NOW, BANGKOK),
  ).toBeNull()
})

test('nothing moves out of the years of the database', () => {
  const last = createAllDay('2199-12-28', { kind: 'event' })
  const before = {
    start: at('2199-12-28'),
    end: at('2199-12-29'),
    allDay: true,
  }
  const after = {
    start: at('2199-12-29'),
    end: at('2199-12-30'),
    allDay: true,
  }
  expect(dragItem(last, { before, after, edge: null }, NOW, BANGKOK)).toBeNull()
})

test('an item keeps its timezone, and moves by the clock of the device', () => {
  const call = { ...EXAM, timezone: NEW_YORK }
  expect(drag(call, null, '2026-12-30 09:00')).toMatchObject({
    timezone: NEW_YORK,
    start_at: instant('2026-12-30T09:00+07:00'),
  })
})

test('the clock counts across a change of the clocks', () => {
  // On 8 March 2026 the clocks in New York go from 02:00 to 03:00, and on 1 November back.
  const event = createEvent('2026-03-07T20:00:00-05:00', '2026-03-07T21:00:00-05:00')
  expect(drag(event, null, '2026-03-08 20:00', { timezone: NEW_YORK })).toMatchObject({
    start_at: instant('2026-03-08T20:00-04:00'),
    end_at: instant('2026-03-08T21:00-04:00'),
  })
})

test('a time that is skipped comes later and keeps its length', () => {
  const event = createEvent('2026-03-07T02:30:00-05:00', '2026-03-07T03:00:00-05:00')
  expect(drag(event, null, '2026-03-08 02:30', { timezone: NEW_YORK })).toMatchObject({
    start_at: instant('2026-03-08T03:30-04:00'),
    end_at: instant('2026-03-08T04:00-04:00'),
  })
})

test('an event in the hour that comes twice has its real length', () => {
  const event = createEvent('2026-11-01T01:45:00-04:00', '2026-11-01T01:15:00-05:00')
  const block = read(event, 'timeline', NEW_YORK)
  expect(block).toMatchObject({
    start: at('2026-11-01 01:45'),
    end: at('2026-11-01 02:15'),
  })
  expect(drag(event, null, '2026-11-03 09:00', { timezone: NEW_YORK })).toMatchObject({
    start_at: instant('2026-11-03T09:00-05:00'),
    end_at: instant('2026-11-03T09:30-05:00'),
  })
  // Its start is not touched, so it stays the one of the two that it was.
  const second = createEvent('2026-11-01T01:15:00-05:00', '2026-11-01T03:00:00-05:00')
  expect(drag(second, 'end', '2026-11-01 04:00', { timezone: NEW_YORK })).toMatchObject({
    start_at: '2026-11-01T01:15:00-05:00',
    end_at: instant('2026-11-01T04:00-05:00'),
  })
})

test('whole days that are dropped at an hour last one, also without an end and when the clocks change', () => {
  // As the calendar tells it: it does not know an end.
  const drop = (day: string, start: string, timezone: string) => {
    const item = createAllDay(day, { kind: 'event', end_date: day })
    const before = read(item, 'timeline', timezone)
    const after = { start: at(start), end: null, allDay: false }
    return dragItem(item, { before, after, edge: null }, NOW, timezone)
  }
  expect(drop('2026-12-29', '2026-12-29 10:00', BANGKOK)).toMatchObject({
    start_at: instant('2026-12-29T10:00:00+07:00'),
    end_at: instant('2026-12-29T11:00:00+07:00'),
  })
  // There is no 02:15 on that day.
  expect(drop('2027-03-14', '2027-03-14 02:15', NEW_YORK)).toMatchObject({
    start_at: instant('2027-03-14T03:15:00-04:00'),
    end_at: instant('2027-03-14T04:15:00-04:00'),
  })
  const before = read(EXAM, 'timeline')
  expect(dragItem(EXAM, { before, after: { ...before, end: null }, edge: 'end' }, NOW, BANGKOK)).toBeNull()
})
