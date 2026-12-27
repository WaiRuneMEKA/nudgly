import { expect, test } from 'vitest'
import { readPathDay } from './paths'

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
