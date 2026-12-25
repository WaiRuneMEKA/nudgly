import { getLocalDate, isLocalDate } from '../../../shared/localTime'
import {
  getOccurrencesByDate,
  getUndatedOccurrence,
  type DatedOccurrence,
  type Occurrence,
} from '../../../shared/recurrence'
import type { ItemWithDetails } from '../../data/items'

/** Without a key, a series is opened at its first occurrence. */
export function findOccurrence(item: ItemWithDetails, key: string | null): Occurrence | undefined {
  const undated = getUndatedOccurrence(item, item.states)
  if (undated) return undated
  const isDate = item.rrule !== null && key !== null && isLocalDate(key)
  if (isDate) return getOccurrencesByDate(item, item.states, key, key)[0]
  const first = item.start_date ?? getLocalDate(new Date(item.start_at ?? 0), item.timezone)
  return getOccurrencesByDate(item, item.states, first, first)[0]
}

export const isDated = (occurrence: Occurrence): occurrence is DatedOccurrence => occurrence.time !== null
