import { expect, test } from 'vitest'
import { getShortcut, type KeyPress } from './shortcuts.ts'

const press = (key: string, code: string, change: Partial<KeyPress> = {}) =>
  getShortcut({
    key,
    code,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    ...change,
  })

test('letters, arrows and Escape', () => {
  expect(press('n', 'KeyN')).toEqual({ type: 'new' })
  expect(press('T', 'KeyT')).toEqual({ type: 'tasks' })
  expect(press('h', 'KeyH')).toEqual({ type: 'today' })
  expect(press('w', 'KeyW')).toEqual({ type: 'view', view: 'week' })
  expect(press('/', 'Slash')).toEqual({ type: 'search' })
  expect(press('ArrowLeft', 'ArrowLeft')).toEqual({ type: 'previous' })
  expect(press('Backspace', 'Backspace')).toEqual({ type: 'delete' })
  expect(press('Delete', 'Delete')).toEqual({ type: 'delete' })
  expect(press('Escape', 'Escape')).toEqual({ type: 'escape' })
})

test('a Thai keyboard has the same keys', () => {
  expect(press('ื', 'KeyN')).toEqual({ type: 'new' })
  expect(press('ท', 'KeyM')).toEqual({ type: 'view', view: 'month' })
  expect(press('ะ', 'KeyT')).toEqual({ type: 'tasks' })
  expect(press('้', 'KeyH')).toEqual({ type: 'today' })
  expect(press('ฝ', 'Slash')).toEqual({ type: 'search' })
  expect(press('ฟ', 'KeyA')).toBeNull()
})

test('with Latin letters the letter counts, not the place of the key', () => {
  // The key N of a Dvorak keyboard is where L is.
  expect(press('n', 'KeyL')).toEqual({ type: 'new' })
  expect(press('b', 'KeyN')).toBeNull()
})

test('nothing with other keys, or while text is composed', () => {
  expect(press('n', 'KeyN', { metaKey: true })).toBeNull()
  expect(press('n', 'KeyN', { ctrlKey: true })).toBeNull()
  expect(press('˜', 'KeyN', { altKey: true })).toBeNull()
  expect(press('n', 'KeyN', { isComposing: true })).toBeNull()
  expect(press('Enter', 'Enter')).toBeNull()
  expect(press('5', 'Digit5')).toBeNull()
})
