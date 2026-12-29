import { formatClock, getMinutes } from './dateNames.ts'
import {
  addDays,
  countDays,
  DAY_MS,
  getLocalMs,
  toExclusiveEnd,
  toInclusiveEnd,
  toLocalDate,
  toLocalMs,
  type LocalMs,
} from './localTime.ts'
import type { OccurrenceTime, ScheduledItem } from './recurrence.ts'
import {
  isInItemRange,
  moveStart,
  readSchedule,
  toScheduleColumns,
  type Schedule,
  type ScheduleColumns,
} from './schedule.ts'

/** What a grid draws for an occurrence, as a clock of the device shows it. */
export interface Block {
  start: LocalMs
  /** Does not belong to it any more. For whole days, the midnight after the last one. */
  end: LocalMs
  /** Whether it is among the whole days, not among the times */
  allDay: boolean
}

/** A month has only days. A timeline has a row for whole days above the hours. */
export type Grid = 'month' | 'timeline'

const HOUR_MS = 3_600_000
/** A task has no length, but needs some room for its name. */
const TASK_MS = HOUR_MS / 2

const toDays = (first: LocalMs, end: LocalMs): Block => ({
  start: toLocalMs(toLocalDate(first)),
  end: toLocalMs(toExclusiveEnd(toLocalDate(end - 1))),
  allDay: true,
})

export function getBlock(time: OccurrenceTime, grid: Grid, timezone: string): Block {
  if (time.allDay) {
    return {
      start: toLocalMs(time.startDate),
      end: toLocalMs(toExclusiveEnd(time.endDate)),
      allDay: true,
    }
  }
  const start = getLocalMs(time.start, timezone)
  if (time.end === null) {
    const midnight = toLocalMs(toLocalDate(start)) + DAY_MS
    return { start, end: Math.min(start + TASK_MS, midnight), allDay: false }
  }
  let end = getLocalMs(time.end, timezone)
  // When the clocks go back, an end can read earlier than its start.
  if (end <= start) end = start + (time.end.getTime() - time.start.getTime())
  return grid === 'timeline' && end - start >= DAY_MS
    ? toDays(start, end)
    : { start, end, allDay: false }
}

const toStart = (local: LocalMs) => ({
  startDate: toLocalDate(local),
  startTime: formatClock(getMinutes(local)),
})
const toEnd = (local: LocalMs) => ({
  endDate: toLocalDate(local),
  endTime: formatClock(getMinutes(local)),
})

function moveSchedule(schedule: Schedule, before: Block, after: Drag['after']): Schedule {
  const day = toLocalDate(after.start)
  if (!after.allDay) {
    if (!schedule.allDay) return moveStart(schedule, toStart(after.start))
    return {
      ...schedule,
      allDay: false,
      ...toStart(after.start),
      ...toEnd(after.start + HOUR_MS),
    }
  }
  if (schedule.allDay) return moveStart(schedule, { startDate: day })
  // A longer event with times is among the whole days too, and keeps its times there.
  if (before.allDay) {
    const days = countDays(toLocalDate(before.start), day)
    return moveStart(schedule, {
      startDate: addDays(schedule.startDate, days),
    })
  }
  return { ...schedule, allDay: true, startDate: day, endDate: day }
}

const toMs = (time: string | null) => (time === null ? null : Date.parse(time))
export const isSameTime = (a: Omit<ScheduleColumns, 'timezone'>, b: Omit<ScheduleColumns, 'timezone'>) =>
  a.all_day === b.all_day &&
  a.start_date === b.start_date &&
  a.end_date === b.end_date &&
  toMs(a.start_at) === toMs(b.start_at) &&
  toMs(a.end_at) === toMs(b.end_at)

export interface Drag {
  before: Block
  /** Without an end when whole days were dropped among the times */
  after: Omit<Block, 'end'> & { end: LocalMs | null }
  /** The edge that was dragged, or null when all of it moved */
  edge: 'start' | 'end' | null
}

/**
 * The schedule of an item after its block was dragged. Null when that changes nothing, or is not
 * possible. Whatever the user did not move stays exactly as it was, the timezone of the item too.
 */
export function dragItem(
  item: ScheduledItem,
  { before, after, edge }: Drag,
  now: Date,
  timezone: string,
): ScheduleColumns | null {
  // Series and tasks without a date come from elsewhere, and a task has no length.
  if (item.rrule !== null || (item.kind === 'task' && edge !== null)) return null
  const schedule = readSchedule(item, now, timezone)
  if (!schedule.hasDate) return null

  let next: Schedule
  if (edge === null) next = moveSchedule(schedule, before, after)
  else if (edge === 'start') {
    next = schedule.allDay
      ? { ...schedule, startDate: toLocalDate(after.start) }
      : { ...schedule, ...toStart(after.start) }
  } else {
    if (after.end === null) return null
    next = schedule.allDay
      ? { ...schedule, endDate: toInclusiveEnd(toLocalDate(after.end)) }
      : { ...schedule, ...toEnd(after.end) }
  }
  if (!isInItemRange(next)) return null

  const columns = {
    ...toScheduleColumns(next, timezone, { schedule, item }),
    timezone: item.timezone,
  }
  const { start_at, end_at, start_date, end_date } = columns
  if (start_date !== null && end_date !== null && end_date < start_date) return null
  if (start_at !== null && end_at !== null && Date.parse(end_at) <= Date.parse(start_at)) {
    if (edge !== null) return null
    // The clocks change in between. The event keeps its length then, and whole days become an hour.
    const [start, end] = [toMs(item.start_at), toMs(item.end_at)]
    const length = start === null || end === null ? HOUR_MS : end - start
    columns.end_at = new Date(Date.parse(start_at) + length).toISOString()
  }
  return isSameTime(columns, item) ? null : columns
}
