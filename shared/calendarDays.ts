import { getMinutes } from './dateNames.ts'
import { addDays, getLocalDate, getLocalMs, type LocalDate } from './localTime.ts'
import {
  createFarCheck,
  getOccurrences,
  getReach,
  type DatedOccurrence,
  type OccurrenceState,
  type Reach,
  type ScheduledItem,
  type VisibleDays,
} from './recurrence.ts'

export interface CalendarItem extends ScheduledItem {
  id: string
  title: string
  states: readonly OccurrenceState[]
}

const DAY_MINUTES = 1440

/** What one day shows of an occurrence. */
export interface DayEntry<Item extends CalendarItem = CalendarItem> {
  /** Unique within the day. */
  id: string
  item: Item
  occurrence: DatedOccurrence
  /** Also true on the days that a longer event with times covers completely. */
  isAllDay: boolean
  /** Minutes on the clock since the start of this day, from 0 to 1440. */
  start: number
  /** Null for a task, which has only a moment when it is due. */
  end: number | null
  startsBefore: boolean
  endsAfter: boolean
}

interface Span {
  first: LocalDate
  last: LocalDate
  /** Minutes on the first and on the last day */
  start: number
  end: number | null
}

function getSpan({ time }: DatedOccurrence, timezone: string): Span {
  if (time.allDay)
    return {
      first: time.startDate,
      last: time.endDate,
      start: 0,
      end: DAY_MINUTES,
    }
  const first = getLocalDate(time.start, timezone)
  const start = getMinutes(getLocalMs(time.start, timezone))
  if (time.end === null) return { first, last: first, start, end: null }

  // An event until midnight does not reach the next day.
  const last = getLocalDate(
    new Date(Math.max(time.start.getTime(), time.end.getTime() - 1)),
    timezone,
  )
  const minutes = getMinutes(getLocalMs(time.end, timezone))
  const endsAtMidnight = getLocalDate(time.end, timezone) > last
  const end = endsAtMidnight ? DAY_MINUTES : minutes
  // When the clocks go back, an end can read earlier than its start.
  return {
    first,
    last,
    start,
    end: first === last ? Math.max(start, end) : end,
  }
}

function createEntry<Item extends CalendarItem>(
  item: Item,
  occurrence: DatedOccurrence,
  span: Span,
  date: LocalDate,
): DayEntry<Item> {
  const startsBefore = date > span.first
  const endsAfter = date < span.last
  return {
    id: `${item.id} ${occurrence.key}`,
    item,
    occurrence,
    isAllDay: occurrence.time.allDay || (startsBefore && endsAfter),
    start: startsBefore ? 0 : span.start,
    end: endsAfter ? DAY_MINUTES : span.end,
    startsBefore,
    endsAfter,
  }
}

/** What the first day of an occurrence shows, and the days that it covers. */
export function getFirstEntry<Item extends CalendarItem>(
  item: Item,
  occurrence: DatedOccurrence,
  timezone: string,
): { entry: DayEntry<Item>; first: LocalDate; last: LocalDate } {
  const span = getSpan(occurrence, timezone)
  return {
    entry: createEntry(item, occurrence, span, span.first),
    first: span.first,
    last: span.last,
  }
}

/** All-day ones first, and then by time. */
export function compareEntries(a: DayEntry, b: DayEntry): number {
  return (
    Number(b.isAllDay) - Number(a.isAllDay) ||
    a.start - b.start ||
    (a.end ?? a.start) - (b.end ?? b.start) ||
    a.item.title.localeCompare(b.item.title) ||
    (a.id < b.id ? -1 : 1)
  )
}

interface Placed {
  occurrence: DatedOccurrence
  span: Span
}

const MAX_RANGES = 60
/** Of series, whose occurrences take the longest. Items are never changed in place, only replaced. */
const knownSeries = new WeakMap<CalendarItem, Map<string, Placed[]>>()

function place(item: CalendarItem, days: VisibleDays): Placed[] {
  return getOccurrences(item, item.states, days).map((occurrence) => ({
    occurrence,
    span: getSpan(occurrence, days.timezone),
  }))
}

function getPlaced(item: CalendarItem, days: VisibleDays): Placed[] {
  if (item.rrule === null) return place(item, days)
  let ranges = knownSeries.get(item)
  if (!ranges || ranges.size >= MAX_RANGES) {
    ranges = new Map()
    knownSeries.set(item, ranges)
  }
  const key = `${days.from} ${days.to} ${days.timezone}`
  let placed = ranges.get(key)
  if (!placed) {
    placed = place(item, days)
    ranges.set(key, placed)
  }
  return placed
}

type DayEntries<Item extends CalendarItem> = ReadonlyMap<LocalDate, readonly DayEntry<Item>[]>

interface KnownList {
  /** Of each item, in the same order */
  reaches: Reach[]
  /** What was asked before, by its days and timezone */
  days: Map<string, DayEntries<CalendarItem>>
}

/** Each month asks for its days, and again when it comes back. A list is never changed in place. */
const knownLists = new WeakMap<readonly CalendarItem[], KnownList>()

function getKnownList(items: readonly CalendarItem[]): KnownList {
  let known = knownLists.get(items)
  if (!known) {
    known = { reaches: items.map(getReach), days: new Map() }
    knownLists.set(items, known)
  }
  return known
}

/**
 * The entries of each day, all-day ones first and then by time. Days without entries are missing. The
 * timezone is the one of the screen. The same list and days give the same object.
 */
export function getDayEntries<Item extends CalendarItem>(
  items: readonly Item[],
  days: VisibleDays,
): DayEntries<Item> {
  const known = getKnownList(items)
  const key = `${days.from} ${days.to} ${days.timezone}`
  // They were made from this list, so they have its type.
  const before = known.days.get(key) as DayEntries<Item> | undefined
  if (before) return before

  const entries = new Map<LocalDate, DayEntry<Item>[]>()
  const isFarAway = createFarCheck(days)
  for (const [index, item] of items.entries()) {
    const reach = known.reaches[index]
    if (reach && isFarAway(reach)) continue
    for (const { occurrence, span } of getPlaced(item, days)) {
      const last = span.last < days.to ? span.last : days.to
      for (
        let date = span.first > days.from ? span.first : days.from;
        date <= last;
        date = addDays(date, 1)
      ) {
        const entry = createEntry(item, occurrence, span, date)
        const list = entries.get(date)
        if (list) list.push(entry)
        else entries.set(date, [entry])
      }
    }
  }
  for (const list of entries.values()) list.sort(compareEntries)
  if (known.days.size >= MAX_RANGES) known.days.clear()
  known.days.set(key, entries)
  return entries
}
