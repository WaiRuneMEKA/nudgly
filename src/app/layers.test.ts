import { expect, test } from 'vitest'
import type { Location } from 'react-router'
import { getLayers } from './layers'

const at = (pathname: string, below?: Location): Location => ({
  pathname,
  search: '',
  hash: '',
  key: pathname,
  state: below ? { below, steps: 1 } : null,
})
const describe = (location: Location) =>
  getLayers(location).map(({ location, kind }) => `${kind} ${location.pathname}`)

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
