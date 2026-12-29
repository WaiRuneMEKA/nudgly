import { useMemo } from 'react'
import { describePassedAlerts, getChangedAlerts, getPassedAlerts } from '../../../shared/passedAlerts'
import { hasValidRepeatEnd, isSameRepeat } from '../../../shared/repeatChoices'
import { isInItemRange, isSameSchedule } from '../../../shared/schedule'
import type { ItemWithDetails } from '../../data/items'
import { useNow } from '../../lib/useNow'
import { toFields } from './draft'
import { findOccurrence } from './occurrence'
import type { ItemFormState } from './useItemForm'

/**
 * Says which of the chosen alerts will not be sent, because their time has passed, or null. What an item
 * had before counts only when it comes at another time now, because it can have been sent.
 */
export function usePassedAlerts(
  form: ItemFormState,
  /** The newest version that this device knows, or undefined for a new item */
  latest: ItemWithDetails | undefined,
): string | null {
  const now = useNow()
  const { initial, item, occurrenceKey, original, schedule, repeat, alerts, context } = form
  const { timezone } = context
  return useMemo(() => {
    const stored = latest ?? item
    if (stored && findOccurrence(stored, occurrenceKey)?.completedAt != null) return null
    if (alerts.length === 0 || !isInItemRange(schedule)) return null
    // The form says what is wrong with it.
    if (!hasValidRepeatEnd(repeat, schedule.startDate)) return null
    const fields = toFields({ ...initial, schedule, repeat, alerts }, timezone, original)
    const next = { ...fields, kind: schedule.kind, deleted_at: null }
    const before = isSameRepeat(repeat, initial.repeat) ? original : undefined
    const passed = getPassedAlerts(
      next,
      // Other dates have other occurrences.
      before && isSameSchedule(schedule, initial.schedule) ? (stored?.states ?? []) : [],
      before ? getChangedAlerts(before.item, next, alerts) : alerts,
      now,
    )
    return describePassedAlerts(passed, schedule.kind, timezone)
  }, [now, latest, item, occurrenceKey, initial, original, schedule, repeat, alerts, timezone])
}
