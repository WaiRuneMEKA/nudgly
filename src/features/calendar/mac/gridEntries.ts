import type { EventDisplayInfo, EventInput } from '@fullcalendar/react'
import { getBlock, type Grid } from '../../../../shared/calendarBlocks'
import { getDayEntries, type DayEntry } from '../../../../shared/calendarDays'
import {
  addDays,
  DAY_MS,
  getWeekStart,
  toLocalDate,
  toLocalMs,
  type LocalDate,
  type LocalMs,
} from '../../../../shared/localTime'
import { getMonthIndex, getMonthStart } from '../../../../shared/monthGrid'
import type { VisibleItem } from '../../../data/visibleItems'

export type Entry = DayEntry<VisibleItem>
export type GridView = 'day' | 'week' | 'month'

/** A new item has no version before it is saved. */
export const isStored = ({ rev }: VisibleItem) => rev > 0

/** The days that a view shows. */
export function getRange(view: GridView, date: LocalDate): { from: LocalDate; to: LocalDate } {
  if (view === 'day') return { from: date, to: date }
  if (view === 'week') return { from: getWeekStart(date), to: addDays(getWeekStart(date), 6) }
  const from = getWeekStart(getMonthStart(getMonthIndex(date)))
  return { from, to: addDays(from, 41) }
}

/**
 * FullCalendar only draws. It gets local times as if they were UTC, see LocalMs, so that timezones,
 * series and changes of the clocks stay in shared/.
 */
export const toGridDate = (local: LocalMs) => new Date(local)

const coversDays = ({ start, end }: { start: LocalMs; end: LocalMs }) =>
  toLocalDate(start) !== toLocalDate(end - 1)

/**
 * Every occurrence in the days once. The open item can look different from the stored one, or be a new
 * one that is not stored at all.
 */
export function createGridEvents(
  items: readonly VisibleItem[],
  view: GridView,
  date: LocalDate,
  timezone: string,
  openItem: VisibleItem | null = null,
  /** False while something is not saved */
  canDrag = true,
): EventInput[] {
  const { from, to } = getRange(view, date)
  const grid: Grid = view === 'month' ? 'month' : 'timeline'
  // An event of the night before can end on the first day.
  const getEntries = (list: readonly VisibleItem[]) =>
    [...getDayEntries(list, { from, to, timezone }).values()].flat()
  // The days of the others are known already, and stay so while someone types.
  const others = getEntries(items).filter(({ item }) => item.id !== openItem?.id)
  const entries = new Map(
    [...others, ...(openItem ? getEntries([openItem]) : [])].map((entry) => [entry.id, entry]),
  )
  return [...entries.values()]
    .map((entry) => ({
      entry,
      block: getBlock(entry.occurrence.time, grid, timezone),
    }))
    .sort((a, b) => {
      const isDays = ({ block }: typeof a) => block.allDay || coversDays(block)
      return (
        Number(isDays(b)) - Number(isDays(a)) ||
        Math.max(a.block.start, toLocalMs(from)) - Math.max(b.block.start, toLocalMs(from)) ||
        (isDays(a)
          ? Math.round((b.block.end - a.block.end) / DAY_MS)
          : a.block.end - b.block.end) ||
        a.entry.item.title.localeCompare(b.entry.item.title)
      )
    })
    .map(({ entry, block }, order): EventInput => {
      const { item } = entry
      const isEvent = item.kind === 'event'
      // Series can be moved when the app asks which occurrences are meant.
      const isSingle = canDrag && item.rrule === null && isStored(item)
      // The edge of an event with times has no time among the whole days.
      const hasEdges = isEvent && (!block.allDay || item.all_day)
      return {
        id: entry.id,
        title: item.title,
        start: toGridDate(block.start),
        end: toGridDate(block.end),
        allDay: block.allDay,
        display: isEvent && (block.allDay || coversDays(block)) ? 'block' : 'list-item',
        startEditable: isSingle,
        durationEditable: isSingle && hasEdges,
        extendedProps: { entry, block, order },
      }
    })
}

type Shown = Pick<EventDisplayInfo, 'event' | 'view'>

/** Whether the event is in a column of hours, not in a row. */
export const isInColumn = ({ event, view }: Shown) =>
  view.type.startsWith('timeGrid') && !event.allDay

/** Whether it is a capsule over whole days. The others in a row are lines with a time. */
export const isPill = ({ event }: Shown) => event.display === 'block'
