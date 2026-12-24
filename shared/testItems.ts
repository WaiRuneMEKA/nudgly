import type { OccurrenceState, ScheduledItem } from './recurrence.ts'

const BASE: ScheduledItem = {
  kind: 'task',
  all_day: false,
  start_at: null,
  end_at: null,
  start_date: null,
  end_date: null,
  timezone: 'Asia/Bangkok',
  rrule: null,
  deleted_at: null,
}

/** For tests: a task without a date, unless the fields say more. */
export function createItem(fields: Partial<ScheduledItem> = {}): ScheduledItem {
  return { ...BASE, ...fields }
}

export function createAllDay(
  startDate: string,
  fields: Partial<ScheduledItem> = {},
): ScheduledItem {
  return createItem({ all_day: true, start_date: startDate, end_date: startDate, ...fields })
}

export function completed(key: string): OccurrenceState {
  return { occurrence_key: key, completed_at: '2026-12-01T00:00:00+00:00', is_cancelled: false }
}

export function cancelled(key: string): OccurrenceState {
  return { occurrence_key: key, completed_at: null, is_cancelled: true }
}
