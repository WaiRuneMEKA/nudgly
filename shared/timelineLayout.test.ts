import { expect, test } from 'vitest'
import { layoutTimeline } from './timelineLayout.ts'

/** "column/columns" of spans given as [start, end]. */
const layout = (...spans: [number, number][]) =>
  layoutTimeline(spans.map(([start, end]) => ({ start, end }))).map(
    ({ column, columns }) => `${column}/${columns}`,
  )

test('entries that do not overlap use the full width', () => {
  expect(layout()).toEqual([])
  expect(layout([0, 60], [60, 120], [300, 360])).toEqual(['0/1', '0/1', '0/1'])
})

test('entries at the same time share the width', () => {
  expect(layout([0, 60], [0, 60], [30, 90])).toEqual(['0/3', '1/3', '2/3'])
})

test('a column is used again when it is free, within one connected group', () => {
  // The long entry connects the two short ones.
  expect(layout([0, 180], [0, 60], [60, 120])).toEqual(['0/2', '1/2', '1/2'])
  expect(layout([0, 180], [0, 60], [60, 120], [180, 240])).toEqual(['0/2', '1/2', '1/2', '0/1'])
})

test('the longer entry comes first, but the result keeps the order of the input', () => {
  expect(layout([30, 60], [0, 30], [0, 120])).toEqual(['1/2', '1/2', '0/2'])
})
