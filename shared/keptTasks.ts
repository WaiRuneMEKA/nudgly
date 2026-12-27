import type { OccurrenceState } from './recurrence.ts'
import type { TaskGroup, TaskListItem, TaskRow } from './taskList.ts'

/** A row whose circle was tapped, which stays in its place for a moment. */
export interface KeptTask {
  /** Of the row */
  id: string
  itemId: string
  key: string
  /** What the occurrence had before the tap, which is what keeps the row in the list */
  before: OccurrenceState | undefined
}

const isOf =
  (key: string) =>
  ({ occurrence_key }: OccurrenceState) =>
    occurrence_key === key

/**
 * The items as if the kept rows had not been tapped. So everything stays in its place, and the next
 * occurrence of a series comes only when the row leaves.
 */
export function withKept<Item extends TaskListItem>(
  items: readonly Item[],
  kept: readonly KeptTask[],
): readonly Item[] {
  if (kept.length === 0) return items
  return items.map((item) => {
    const own = kept.filter(({ itemId }) => itemId === item.id)
    if (own.length === 0) return item
    const states = own.reduce<OccurrenceState[]>(
      (current, { key, before }) => [
        ...current.filter((state) => !isOf(key)(state)),
        ...(before ? [before] : []),
      ],
      [...item.states],
    )
    return { ...item, states }
  })
}

/** Gives the kept rows the item and the circle that they really have. */
export function showKept<Item extends TaskListItem>(
  groups: readonly TaskGroup<Item>[],
  kept: readonly KeptTask[],
  items: readonly Item[],
): readonly TaskGroup<Item>[] {
  if (kept.length === 0) return groups
  const show = (row: TaskRow<Item>): TaskRow<Item> => {
    const own = kept.find(({ id }) => id === row.id)
    const item = own && items.find(({ id }) => id === own.itemId)
    if (!item) return row
    const completedAt = item.states.find(isOf(own.key))?.completed_at ?? null
    return { ...row, item, occurrence: { ...row.occurrence, completedAt } }
  }
  return groups.map((group) => ({ ...group, rows: group.rows.map(show) }))
}

/** The first rows of a long list. The counts stay those of the whole groups. */
export function takeRows<Item extends TaskListItem>(
  groups: readonly TaskGroup<Item>[],
  limit: number,
): { groups: readonly TaskGroup<Item>[]; hasMore: boolean } {
  let left = limit
  const taken: TaskGroup<Item>[] = []
  for (const group of groups) {
    if (left <= 0) return { groups: taken, hasMore: true }
    taken.push(group.rows.length > left ? { ...group, rows: group.rows.slice(0, left) } : group)
    left -= group.rows.length
  }
  return { groups: taken, hasMore: left < 0 }
}
