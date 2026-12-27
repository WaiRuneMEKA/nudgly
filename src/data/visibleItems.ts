import type { Category } from './categories'
import type { ItemWithDetails } from './items'

/** An item with the color of its calendar, which can also be one that is switched off. */
export type VisibleItem = ItemWithDetails & { color: string }

const UNKNOWN_COLOR = '#8E8E93'

export function getVisibleItem(
  item: ItemWithDetails,
  categories: readonly Category[],
): VisibleItem {
  return withColor(item, categories.find(({ id }) => id === item.category_id)?.color)
}

/** An item that did not change stays the same object, so that its days are not calculated again. */
const known = new WeakMap<ItemWithDetails, VisibleItem>()

function withColor(item: ItemWithDetails, color = UNKNOWN_COLOR): VisibleItem {
  const previous = known.get(item)
  if (previous?.color === color) return previous
  const visible = { ...item, color }
  known.set(item, visible)
  return visible
}

/** The items of all calendars. */
export function getAllItems(
  items: readonly ItemWithDetails[],
  categories: readonly Category[],
): VisibleItem[] {
  const colors = new Map(categories.map(({ id, color }) => [id, color]))
  return items.map((item) => withColor(item, colors.get(item.category_id)))
}

/**
 * Leaves out the items of calendars that are switched off. Archived calendars still show their items.
 * An item can arrive before its new calendar does, and then it is shown in gray.
 */
export function getVisibleItems(
  items: readonly ItemWithDetails[],
  categories: readonly Category[],
): VisibleItem[] {
  const byId = new Map(categories.map((category) => [category.id, category]))
  return items.flatMap((item) => {
    const category = byId.get(item.category_id)
    if (category && !category.is_visible) return []
    return [withColor(item, category?.color)]
  })
}
