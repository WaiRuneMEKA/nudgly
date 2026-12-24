import { expect, test } from 'vitest'
import { toAppPath } from './appPath'

const ORIGIN = 'https://nudgly.example'

test.each([
  ['/', '/'],
  ['/tasks', '/tasks'],
  ['/item/1?occurrence=2026-12-28#notes', '/item/1?occurrence=2026-12-28#notes'],
  ['/a/../tasks', '/tasks'],
])('%s stays inside the app', (value, expected) => {
  expect(toAppPath(value, ORIGIN)).toBe(expected)
})

test.each([
  '//example.com',
  '/\\example.com',
  '/\t/example.com',
  '/.//evil.com',
  '/x/..//evil.com',
  'https://example.com/tasks',
  'https://nudgly.example/tasks',
  'javascript:alert(1)',
  'tasks',
  '',
  '//',
  null,
  undefined,
  42,
  { url: '/tasks' },
])('%s is refused', (value) => {
  expect(toAppPath(value, ORIGIN)).toBeNull()
})
