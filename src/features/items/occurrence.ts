import { isLocalDate } from '../../../shared/localTime'
import {
  getFirstOccurrence,
  getOccurrencesByDate,
  getUndatedOccurrence,
  type DatedOccurrence,
  type Occurrence,
} from '../../../shared/recurrence'
import { getOccurrenceItem } from '../../../shared/schedule'
import type { ItemWithDetails } from '../../data/items'

/** Without a key, a series is opened at the first occurrence that is left. */
export function findOccurrence(item: ItemWithDetails, key: string | null): Occurrence | undefined {
  const undated = getUndatedOccurrence(item, item.states)
  if (undated) return undated
  const isDate = item.rrule !== null && key !== null && isLocalDate(key)
  if (isDate) return getOccurrencesByDate(item, item.states, key, key)[0]
  return getFirstOccurrence(item, item.states)
}

/** What a form edits: the item, or for a series the item as it is at one occurrence. */
export function getEditedItem(item: ItemWithDetails, key: string | null): ItemWithDetails {
  const occurrence = findOccurrence(item, key)
  return occurrence ? getOccurrenceItem(item, occurrence) : item
}

export const isDated = (occurrence: Occurrence): occurrence is DatedOccurrence => occurrence.time !== null
