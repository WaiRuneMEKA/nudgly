import { expect, test } from 'vitest'
import { toAppPath, urlToAppPath } from './appPath'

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

test.each([
  ['https://nudgly.example', '/'],
  ['https://nudgly.example/tasks', '/tasks'],
  ['https://nudgly.example/item/1?occurrence=2026-12-28#notes', '/item/1?occurrence=2026-12-28#notes'],
  ['https://nudgly.example:443/tasks', '/tasks'],
])('the URL %s leads to %s', (value, expected) => {
  expect(urlToAppPath(value, ORIGIN)).toBe(expected)
})

test.each([
  'https://example.com/tasks',
  'https://nudgly.example.com/tasks',
  'https://nudgly.example@example.com/tasks',
  'https://sub.nudgly.example/tasks',
  'https://nudgly.example:8443/tasks',
  'http://nudgly.example/tasks',
  'https://nudgly.example//example.com',
  'https://nudgly.example/.//example.com',
  'javascript:alert(1)',
  '/tasks',
  '//nudgly.example/tasks',
  '',
  null,
  undefined,
  42,
])('the URL %s is refused', (value) => {
  expect(urlToAppPath(value, ORIGIN)).toBeNull()
})
