import { useMemo } from 'react'
import {
  countComingAlerts,
  describePassedAlerts,
  getChangedAlerts,
  getPassedAlerts,
} from '../../../shared/passedAlerts'
import { hasValidRepeatEnd, isSameRepeat } from '../../../shared/repeatChoices'
import { isInItemRange, isSameSchedule } from '../../../shared/schedule'
import type { ItemWithDetails } from '../../data/items'
import { useNow } from '../../lib/useNow'
import { toFields } from './draft'
import { findOccurrence } from './occurrence'
import type { ItemFormState } from './useItemForm'

interface AlertTimes {
  /**
   * Says which of the chosen alerts will not be sent, because their time has passed, or null. What an item
   * had before counts only when it comes at another time now, because it can have been sent.
   */
  passed: string | null
  /** How many will still be sent, also of those that it had before */
  comingCount: number
}

const NO_ALERTS: AlertTimes = { passed: null, comingCount: 0 }

/** What the time of the chosen alerts means for them. */
export function useAlertTimes(
  form: ItemFormState,
  /** The newest version that this device knows, or undefined for a new item */
  latest: ItemWithDetails | undefined,
): AlertTimes {
  const now = useNow()
  const { initial, item, occurrenceKey, original, schedule, repeat, alerts, context } = form
  const { timezone } = context
  return useMemo(() => {
    const stored = latest ?? item
    const isCompleted = stored != null && findOccurrence(stored, occurrenceKey)?.completedAt != null
    if (isCompleted && stored.rrule === null) return NO_ALERTS
    if (alerts.length === 0 || !isInItemRange(schedule)) return NO_ALERTS
    // The form says what is wrong with it.
    if (!hasValidRepeatEnd(repeat, schedule.startDate)) return NO_ALERTS
    const fields = toFields({ ...initial, schedule, repeat, alerts }, timezone, original)
    const next = { ...fields, kind: schedule.kind, deleted_at: null }
    const before = isSameRepeat(repeat, initial.repeat) ? original : undefined
    // Other dates have other occurrences.
    const states =
      before && isSameSchedule(schedule, initial.schedule) ? (stored?.states ?? []) : []
    const passed = getPassedAlerts(
      next,
      states,
      before ? getChangedAlerts(before.item, next, alerts) : alerts,
      now,
    )
    return {
      // Nothing is said about the time of one that is done. The later ones of its series still have alerts.
      passed: isCompleted ? null : describePassedAlerts(passed, schedule.kind, timezone),
      comingCount: countComingAlerts(next, states, fields.reminders, now),
    }
  }, [now, latest, item, occurrenceKey, initial, original, schedule, repeat, alerts, timezone])
}
