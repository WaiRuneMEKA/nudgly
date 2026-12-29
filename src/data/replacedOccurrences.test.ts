import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import type { ItemWithDetails } from './items'
import {
  countReplacements,
  followReplacements,
  forgetReplacements,
  hasOccurrence,
  isUnknown,
  rememberReplacement,
  useCurrentOccurrence,
} from './replacedOccurrences'

afterEach(() => {
  cleanup()
  forgetReplacements()
})

const createSeries = (id: string, change: Partial<ItemWithDetails> = {}) =>
  ({
    id,
    kind: 'event',
    all_day: true,
    start_at: null,
    end_at: null,
    start_date: '2026-12-28',
    end_date: '2026-12-28',
    timezone: 'Asia/Bangkok',
    rrule: 'FREQ=DAILY',
    deleted_at: null,
    states: [],
    reminders: [],
    ...change,
  }) as unknown as ItemWithDetails

test('follows one replacement after the other', () => {
  rememberReplacement({ id: 'a', key: '2026-12-29' }, { id: 'b', key: '2026-12-30' })
  rememberReplacement({ id: 'b', key: '2026-12-30' }, { id: 'c', key: 'single' })
  rememberReplacement({ id: 'c', key: 'single' }, { id: 'c', key: 'single' })
  expect(countReplacements()).toBe(2)
  expect(followReplacements({ id: 'a', key: '2026-12-29' })).toEqual({ id: 'c', key: 'single' })
  expect(followReplacements({ id: 'a', key: '2026-12-28' })).toEqual({ id: 'a', key: '2026-12-28' })
  // Only what came later
  expect(followReplacements({ id: 'a', key: '2026-12-29' }, 1)).toEqual({
    id: 'a',
    key: '2026-12-29',
  })
})

test('all later ones of a series go along by the same number of days', () => {
  rememberReplacement({ id: 'a', key: '2026-12-29' }, { id: 'b', key: '2026-12-31' }, 'moved')
  expect(followReplacements({ id: 'a', key: '2026-12-31' })).toEqual({ id: 'b', key: '2027-01-02' })
  for (const address of [
    { id: 'a', key: '2026-12-28' },
    { id: 'a', key: 'single' },
    { id: 'c', key: '2026-12-31' },
  ]) {
    expect(followReplacements(address)).toEqual(address)
  }
  forgetReplacements()
  // This one alone does not take them along.
  rememberReplacement({ id: 'a', key: '2026-12-29' }, { id: 'b', key: 'single' })
  const later = { id: 'a', key: '2026-12-31' }
  expect(followReplacements(later)).toEqual(later)
  rememberReplacement({ id: 'a', key: '2026-12-30' }, { id: 'c', key: 'single' }, 'unknown')
  expect(isUnknown(followReplacements(later))).toBe(true)
})

test('an occurrence that moves away and back is found', () => {
  rememberReplacement({ id: 'a', key: '2026-12-28' }, { id: 'a', key: '2026-12-29' })
  rememberReplacement({ id: 'a', key: '2026-12-29' }, { id: 'a', key: '2026-12-28' })
  expect(followReplacements({ id: 'a', key: '2026-12-28' })).toEqual({ id: 'a', key: '2026-12-28' })
})

test('an open page goes along, a new one only when nothing is at its address', () => {
  const items = [createSeries('a')]
  const from = { id: 'a', key: '2026-12-28' }
  const to = { id: 'a', key: '2026-12-29' }
  const open = () => renderHook(() => useCurrentOccurrence(items, from.id, from.key))
  const page = open()
  expect(page.result.current).toEqual(from)
  rememberReplacement(from, to)
  page.rerender()
  expect(page.result.current).toEqual(to)
  // All days have moved, and the old address is another occurrence now.
  expect(open().result.current).toEqual(from)
  items[0] = createSeries('a', { start_date: '2026-12-29', end_date: '2026-12-29' })
  expect(open().result.current).toEqual(to)
  forgetReplacements()
  expect(open().result.current).toEqual(from)
})

test('after another rule, nobody knows where the later ones are, also when the first one stayed', () => {
  const monday = { id: 'a', key: '2026-12-28' }
  rememberReplacement(monday, monday, 'unknown')
  expect(followReplacements(monday)).toEqual(monday)
  const later = followReplacements({ id: 'a', key: '2026-12-30' })
  expect(isUnknown(later)).toBe(true)
  const page = renderHook(() => useCurrentOccurrence([createSeries('a')], 'a', '2026-12-30'))
  // Opened after that, the date means what is there now.
  expect(page.result.current).toEqual({ id: 'a', key: '2026-12-30' })
  rememberReplacement(monday, monday, 'unknown')
  page.rerender()
  expect(isUnknown(page.result.current)).toBe(true)
})

test('a page whose occurrence is deleted does not go on to another one', () => {
  rememberReplacement({ id: 'a', key: '2026-12-28' }, { id: 'a', key: '2026-12-29' }, 'moved')
  const start = { start_date: '2026-12-29', end_date: '2026-12-29' }
  const at = { id: 'a', key: '2026-12-30' }
  const { result, rerender } = renderHook(
    ({ items }: { items: ItemWithDetails[] | undefined }) =>
      useCurrentOccurrence(items, at.id, at.key),
    { initialProps: { items: undefined as ItemWithDetails[] | undefined } },
  )
  expect(result.current).toEqual(at)
  rerender({ items: [createSeries('a', start)] })
  expect(result.current).toEqual(at)
  const states = [{ occurrence_key: at.key, completed_at: null, is_cancelled: true }]
  rerender({ items: [createSeries('a', { ...start, states })] })
  expect(result.current).toEqual(at)
})

test('a page that opens with an old list finds its occurrence in the next one', () => {
  const monday = { id: 'a', key: '2026-12-28' }
  rememberReplacement(monday, monday, 'unknown')
  const { result, rerender } = renderHook(
    ({ rrule }) => useCurrentOccurrence([createSeries('a', { rrule })], 'a', '2027-01-01'),
    { initialProps: { rrule: 'FREQ=WEEKLY;BYDAY=MO,TU' } },
  )
  expect(isUnknown(result.current)).toBe(true)
  rerender({ rrule: 'FREQ=WEEKLY;BYDAY=MO,FR' })
  expect(result.current).toEqual({ id: 'a', key: '2027-01-01' })
  // Found once, it stays there.
  rerender({ rrule: 'FREQ=WEEKLY;BYDAY=MO,TU' })
  expect(result.current).toEqual({ id: 'a', key: '2027-01-01' })
})

test('whether an item has an occurrence', () => {
  const cancelled = { occurrence_key: '2026-12-28', completed_at: null, is_cancelled: true }
  const series = createSeries('a', { states: [cancelled] })
  expect(hasOccurrence(series, '2026-12-28')).toBe(false)
  // The first one that is left
  expect(hasOccurrence(series, 'single')).toBe(true)
  const empty = createSeries('a', { states: [cancelled], rrule: 'FREQ=DAILY;UNTIL=20261228' })
  expect(hasOccurrence(empty, 'single')).toBe(false)
  expect(hasOccurrence(series, '2026-12-29')).toBe(true)
  expect(hasOccurrence(series, '2026-12-27')).toBe(false)
  expect(hasOccurrence(series, 'x')).toBe(false)
  expect(hasOccurrence(createSeries('a', { rrule: null }), '2026-12-28')).toBe(true)
  expect(hasOccurrence(createSeries('a', { deleted_at: 'x' }), '2026-12-29')).toBe(false)
})
