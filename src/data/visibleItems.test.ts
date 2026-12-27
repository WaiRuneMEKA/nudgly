import { expect, test } from 'vitest'
import type { Category } from './categories'
import type { ItemWithDetails } from './items'
import { getAllItems, getVisibleItems } from './visibleItems'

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

test('all items include those of hidden calendars, and are the same objects', () => {
  const items = [item('shown'), item('hidden'), item('new')]
  const categories = [category('shown'), category('hidden', { is_visible: false, color: '#FF3B30' })]
  const all = getAllItems(items, categories)
  expect(all.map(({ id, color }) => [id, color])).toEqual([
    ['in-shown', '#34C759'],
    ['in-hidden', '#FF3B30'],
    ['in-new', '#8E8E93'],
  ])
  const visible = getVisibleItems(items, categories)
  expect(visible[0]).toBe(all[0])
  expect(visible[1]).toBe(all[2])
  // Switching a calendar on does not make other objects either.
  expect(getAllItems(items, [category('shown'), category('hidden', { color: '#FF3B30' })])[1]).toBe(
    all[1],
  )
})
