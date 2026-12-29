import { expect, test } from 'vitest'
import { getEditPath, readPathDay, readPathView } from './paths'

test('the day of a calendar page', () => {
  const read = (path?: string) => readPathDay(path, '2026-12-23')
  expect(read('/month/2026-03-10')).toBe('2026-03-10')
  expect(read('/week/2026-03-10')).toBe('2026-03-10')
  expect(read('/day/2026-03-10')).toBe('2026-03-10')
  expect(read('/year/2025')).toBe('2025-01-01')
  expect(read('/year/2026')).toBeNull()
  for (const path of [undefined, '/', '/month/2026-13-40', '/tasks', '/year/x']) {
    expect(read(path)).toBeNull()
  }
})

test('the view of a calendar page', () => {
  expect(readPathView('/week/2026-03-10')).toBe('week')
  expect(readPathView('/year/2025')).toBe('year')
  for (const path of [undefined, '/', '/tasks']) expect(readPathView(path)).toBeNull()
})

test('the form of an item, or of one occurrence', () => {
  expect(getEditPath('a')).toBe('/items/a/edit')
  expect(getEditPath('a', 'single')).toBe('/items/a/edit')
  expect(getEditPath('a', '2026-12-23')).toBe('/items/a/edit?occurrence=2026-12-23')
})
