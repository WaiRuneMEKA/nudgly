import { formatClock, getMinutes, parseClock } from './dateNames.ts'
import { addDays, toLocalDate, toLocalMs, type LocalDate, type LocalMs } from './localTime.ts'
import { isCalendarDate } from './monthGrid.ts'
import type { Schedule } from './schedule.ts'

/** When a new item starts and ends, as chosen in the calendar. Only the day is always known. */
export interface NewItemTimes {
  date: LocalDate
  allDay: boolean
  /** Such as "09:30" */
  time: string | null
  /** Only when it was marked in the calendar. For whole days, the last one. */
  end: { date: LocalDate; time: string | null } | null
}

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const isTime = (text: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text)
const toMs = (date: LocalDate, time: string): LocalMs =>
  toLocalMs(date) + parseClock(time) * MINUTE_MS

/** The query of the address of the form, such as "date=2026-12-29&time=09:30". */
export function toNewItemQuery({ date, allDay, time, end }: NewItemTimes): string {
  const query = [`date=${date}`]
  if (allDay) query.push('allDay=1')
  if (time !== null) query.push(`time=${time}`)
  if (end) query.push(`endDate=${end.date}`)
  if (end?.time != null) query.push(`endTime=${end.time}`)
  return query.join('&')
}

/** Reads it again. An address can say anything, so what makes no sense is left out. */
export function readNewItemQuery(params: URLSearchParams): NewItemTimes | null {
  const date = params.get('date')
  if (date === null || !isCalendarDate(date)) return null
  const endDate = params.get('endDate') ?? date
  const hasEndDate = isCalendarDate(endDate)
  if (params.get('allDay') === '1') {
    const end = params.has('endDate') && hasEndDate && endDate >= date ? { date: endDate, time: null } : null
    return { date, allDay: true, time: null, end }
  }
  const time = params.get('time')
  if (time === null || !isTime(time)) return { date, allDay: false, time: null, end: null }
  const endTime = params.get('endTime')
  const hasEnd =
    hasEndDate && endTime !== null && isTime(endTime) && toMs(endDate, endTime) > toMs(date, time)
  return {
    date,
    allDay: false,
    time,
    end: hasEnd ? { date: endDate, time: endTime } : null,
  }
}

/** The address of the form for a new task. The day is the one on which it is opened. */
export const NEW_TASK_PATH = '/new?kind=task'

/** What a new item should be. Without an answer, the form decides. Times can be in the same address. */
export function readNewItemKind(params: URLSearchParams): 'task' | null {
  return params.get('kind') === 'task' ? 'task' : null
}

/** The half hour that a place in the timeline belongs to. */
export function getHalfHour(local: LocalMs): NewItemTimes {
  const minutes = Math.floor(getMinutes(local) / 30) * 30
  return {
    date: toLocalDate(local),
    allDay: false,
    time: formatClock(minutes),
    end: null,
  }
}

/** What was marked in the timeline, or among the whole days. The end does not belong to it. */
export function getMarkedTimes(start: LocalMs, end: LocalMs, allDay: boolean): NewItemTimes {
  const date = toLocalDate(start)
  if (allDay) {
    const last = addDays(toLocalDate(end), -1)
    return { date, allDay, time: null, end: { date: last, time: null } }
  }
  return {
    date,
    allDay,
    time: formatClock(getMinutes(start)),
    end: { date: toLocalDate(end), time: formatClock(getMinutes(end)) },
  }
}

/** Puts the times into a new schedule. Without an end, an event lasts an hour. */
export function withTimes(schedule: Schedule, times: NewItemTimes): Schedule {
  const { date, allDay, time, end } = times
  if (allDay) return { ...schedule, allDay, startDate: date, endDate: end?.date ?? date }
  if (time === null) return schedule
  const local = end?.time != null ? toMs(end.date, end.time) : toMs(date, time) + HOUR_MS
  return {
    ...schedule,
    startDate: date,
    startTime: time,
    endDate: toLocalDate(local),
    endTime: formatClock(getMinutes(local)),
  }
}
