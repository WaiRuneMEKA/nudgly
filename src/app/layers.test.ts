import { expect, test } from 'vitest'
import type { Location } from 'react-router'
import { countStepsToCalendar, getGuessOptions, getLayers, getTapOptions } from './layers'
import type { Layout } from './useLayout'

const at = (pathname: string, below?: Location): Location => ({
  pathname,
  search: '',
  hash: '',
  key: pathname,
  state: below ? { below, steps: 1 } : null,
})
const describe = (location: Location, layout: Layout = 'phone') =>
  getLayers(location, layout).map(({ location, kind }) => `${kind} ${location.pathname}`)
const getKeys = (location: Location, layout: Layout) =>
  getLayers(location, layout).map(({ key }) => key)

test('what is open lies on the pages that it came from', () => {
  const details = at('/items/1', at('/month/2026-12-23'))
  expect(describe(at('/items/1/edit', details))).toEqual([
    'page /month/2026-12-23',
    'page /items/1',
    'sheet /items/1/edit',
  ])
})

test('a sheet that was opened by its address has a page below', () => {
  expect(describe(at('/new'))).toEqual(['page /', 'sheet /new'])
  expect(describe(at('/items/1/edit'))).toEqual(['page /items/1', 'sheet /items/1/edit'])
  expect(describe(at('/calendars/new'))).toEqual(['page /', 'sheet /calendars/new'])
  expect(describe(at('/items/1'))).toEqual(['page /items/1'])
})

test('on a Mac an item lies on the calendar, without its details below the form', () => {
  const details = at('/items/1', at('/month/2026-12-23'))
  const edit = at('/items/1/edit', details)
  expect(describe(edit, 'mac')).toEqual(['page /month/2026-12-23', 'popover /items/1/edit'])
  expect(describe(at('/items/1'), 'mac')).toEqual(['page /', 'popover /items/1'])
  expect(describe(at('/new'), 'mac')).toEqual(['page /', 'popover /new'])
  expect(describe(at('/items/1', at('/tasks')), 'mac')).toEqual(['page /tasks', 'popover /items/1'])
  expect(describe(at('/settings', at('/')), 'mac')).toEqual(['page /', 'sheet /settings'])
})

test('an item keeps its key in both layouts, and the calendar when the item closes', () => {
  for (const location of [
    at('/items/1'),
    at('/items/1/edit'),
    at('/new', at('/week/2026-12-23')),
    at('/items/1/edit', at('/items/1', at('/'))),
  ]) {
    expect(getKeys(location, 'mac').at(-1)).toBe(getKeys(location, 'phone').at(-1))
    expect(getKeys(location, 'mac')[0]).toBe('calendar')
  }
  expect(getKeys(at('/'), 'mac')).toEqual(['calendar'])
  expect(getKeys(at('/'), 'phone')).toEqual(['0'])
})

test('the way back from an item to the calendar', () => {
  expect(countStepsToCalendar(at('/items/1', at('/')))).toBe(1)
  expect(countStepsToCalendar(at('/items/1/edit', at('/items/1', at('/'))))).toBe(2)
  expect(countStepsToCalendar(at('/items/1', at('/search', at('/'))))).toBe(2)
  expect(countStepsToCalendar(at('/items/1'))).toBeNull()
})

test('Tasks opens on the calendar page of a phone, and replaces it on a Mac', () => {
  const tasks = at('/tasks', at('/day/2026-12-23'))
  expect(describe(tasks)).toEqual(['page /day/2026-12-23', 'page /tasks'])
  expect(describe(tasks, 'mac')).toEqual(['page /tasks'])
  expect(describe(at('/tasks'))).toEqual(['page /tasks'])
  expect(describe(at('/tasks'), 'mac')).toEqual(['page /tasks'])

  const edit = at('/items/1/edit', at('/items/1', tasks))
  expect(describe(edit)).toEqual([
    'page /day/2026-12-23',
    'page /tasks',
    'page /items/1',
    'sheet /items/1/edit',
  ])
  expect(describe(edit, 'mac')).toEqual(['page /tasks', 'popover /items/1/edit'])
  expect(describe(at('/new', tasks), 'mac')).toEqual(['page /tasks', 'popover /new'])
  expect(describe(at('/items/1', at('/search', tasks)), 'mac')).toEqual([
    'page /tasks',
    'page /search',
    'popover /items/1',
  ])
})

test('Tasks and what is on it stay the same when the window changes between the layouts', () => {
  const tasks = at('/tasks', at('/'))
  for (const location of [tasks, at('/new', tasks), at('/items/1', tasks)]) {
    const phone = getKeys(location, 'phone')
    expect(getKeys(location, 'mac')).toEqual(phone.slice(1))
  }
})

test('the way back from an item on Tasks ends there', () => {
  const tasks = at('/tasks', at('/day/2026-12-23'))
  expect(countStepsToCalendar(at('/items/1', tasks))).toBe(1)
  expect(countStepsToCalendar(at('/items/1/edit', at('/items/1', tasks)))).toBe(2)
  expect(countStepsToCalendar(tasks)).toBe(0)
})

test('a guess lies on what was open, and only another guess takes its place', () => {
  const details = at('/items/1', at('/month/2026-12-23'))
  const guess = getGuessOptions(details)
  expect(guess).toEqual({ replace: false, state: { below: details, steps: 1, isGuess: true } })
  const guessed = { ...at('/items/2'), state: guess.state }
  expect(getGuessOptions(guessed)).toEqual({ replace: true, state: guess.state })
})

test('a tap opens nothing twice and replaces a wrong guess', () => {
  const { state } = getGuessOptions(at('/tasks'))
  window.history.replaceState({ usr: state }, '', '/items/2?occurrence=2026-12-23')
  expect(getTapOptions('/items/2?occurrence=2026-12-23')).toBeNull()
  expect(getTapOptions('/items/2?occurrence=2026-12-24')).toEqual({ replace: true, state })
  expect(getTapOptions('/tasks')).toEqual({})

  window.history.replaceState({ usr: at('/items/2', at('/')).state as unknown }, '', '/items/2')
  expect(getTapOptions('/items/1')).toEqual({})
  window.history.replaceState(null, '', '/')
  expect(getTapOptions('/items/1')).toEqual({})
})
