import { expect, test } from 'vitest'
import type { Category } from './categories'
import type { ItemWithDetails } from './items'
import { getVisibleItems } from './visibleItems'

const category = (id: string, changes: Partial<Category> = {}) =>
  ({
    id,
    color: '#34C759',
    is_visible: true,
    archived_at: null,
    ...changes,
  }) as Category
const item = (category_id: string) => ({ id: `in-${category_id}`, category_id }) as ItemWithDetails

test('leaves out hidden calendars, and keeps archived and unknown ones', () => {
  const items = getVisibleItems(
    [item('shown'), item('hidden'), item('archived'), item('new')],
    [
      category('shown'),
      category('hidden', { is_visible: false }),
      category('archived', {
        archived_at: '2026-12-01T00:00:00Z',
        color: '#FF3B30',
      }),
    ],
  )
  expect(items.map(({ id, color }) => [id, color])).toEqual([
    ['in-shown', '#34C759'],
    ['in-archived', '#FF3B30'],
    ['in-new', '#8E8E93'],
  ])
})

test('an item stays the same object until it or its color changes', () => {
  const items = [item('shown')]
  const [first] = getVisibleItems(items, [category('shown')])
  expect(getVisibleItems(items, [category('shown')])[0]).toBe(first)
  const [recolored] = getVisibleItems(items, [category('shown', { color: '#FF3B30' })])
  expect(recolored?.color).toBe('#FF3B30')
})
