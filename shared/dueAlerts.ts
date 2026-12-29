import { getAlertTag } from './alertTag.ts'
import { getAlerts, type Reminder } from './alerts.ts'
import type { OccurrenceState, ScheduledItem } from './recurrence.ts'

export interface ItemWithAlerts extends ScheduledItem {
  id: string
  reminders: readonly Reminder[]
  states: readonly OccurrenceState[]
}

/** An alert whose notification can have been tapped */
export interface DueAlert {
  id: string
  /** Of the occurrence */
  key: string
  /** Of its notification */
  tag: string
  fireAt: Date
}

/** A notification can come this long after its time, when the app is hidden already. */
const DELAY_MS = 60_000
/** Later, nobody expects the item of an old notification. */
const MAX_AGE_MS = 30 * 60_000

export const isTooOld = ({ fireAt }: Pick<DueAlert, 'fireAt'>, now: Date): boolean =>
  now.getTime() - fireAt.getTime() > MAX_AGE_MS

/** The alerts that were due while the app was hidden, the last one first. */
export function getDueAlerts(
  items: readonly ItemWithAlerts[],
  hiddenAt: Date,
  now: Date,
): DueAlert[] {
  const from = new Date(Math.max(hiddenAt.getTime() - DELAY_MS, now.getTime() - MAX_AGE_MS))
  // The end does not belong to the range, but now does.
  const range = { from, to: new Date(now.getTime() + 1) }
  return items
    .flatMap((item) =>
      getAlerts(item, item.states, item.reminders, range).map(({ occurrence: { key }, fireAt }) => ({
        id: item.id,
        key,
        tag: getAlertTag(item.id, key, fireAt),
        fireAt,
      })),
    )
    .sort((a, b) => b.fireAt.getTime() - a.fireAt.getTime())
}

/**
 * The alert whose notification was probably tapped: the last one that was not opened before. One that is
 * still on the screen was not tapped, because a tap takes it away.
 */
export const chooseDueAlert = (
  alerts: readonly DueAlert[],
  openedTags: ReadonlySet<string>,
  shownTags: readonly string[],
): DueAlert | undefined =>
  alerts.find(({ tag }) => !openedTags.has(tag) && !shownTags.includes(tag))
