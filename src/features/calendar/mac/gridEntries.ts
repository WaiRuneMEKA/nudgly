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
import type { OpenItem } from './openItem'

export type Entry = DayEntry<VisibleItem>
export type GridView = 'day' | 'week' | 'month'

/** A new item has no version before it is saved. */
export const isStored = ({ rev }: VisibleItem) => rev > 0

export interface Days {
  from: LocalDate
  to: LocalDate
}

/** The days that a view shows, for a month when it is opened. */
export function getRange(view: GridView, date: LocalDate): Days {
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

/** The entries of the open item. An occurrence keeps its address, whatever its new date is. */
function getOpenEntries(
  openItem: OpenItem | null,
  getEntries: (items: readonly VisibleItem[]) => Entry[],
): Entry[] {
  if (!openItem?.item) return []
  const { item, entryId, aloneKey } = openItem
  if (aloneKey === null || entryId === null) return getEntries([item])
  return getEntries([{ ...item, rrule: null }]).map((entry) => ({
    ...entry,
    id: entryId,
    item,
    occurrence: { ...entry.occurrence, key: aloneKey },
  }))
}

/**
 * Every occurrence in the days once. The open item can look different from the stored one, or be a new
 * one that is not stored at all.
 */
export function createGridEvents(
  items: readonly VisibleItem[],
  grid: Grid,
  { from, to }: Days,
  timezone: string,
  openItem: OpenItem | null = null,
  /** Not while something is not saved */
  canDrag: (item: VisibleItem) => boolean = () => true,
): EventInput[] {
  // An event of the night before can end on the first day.
  const getEntries = (list: readonly VisibleItem[]) =>
    [...getDayEntries(list, { from, to, timezone }).values()].flat()
  // The days of the others are known already, and stay so while someone types.
  const others = getEntries(items).filter(({ id, item }) => {
    if (!openItem) return true
    const { entryId, aloneKey, copyId } = openItem
    return id !== copyId && (aloneKey === null ? item.id !== openItem.item?.id : id !== entryId)
  })
  const entries = new Map(
    [...others, ...getOpenEntries(openItem, getEntries)].map((entry) => [entry.id, entry]),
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
      const isMovable = isStored(item) && canDrag(item)
      // The edge of an event with times has no time among the whole days.
      const hasEdges = isEvent && (!block.allDay || item.all_day)
      return {
        id: entry.id,
        title: item.title,
        start: toGridDate(block.start),
        end: toGridDate(block.end),
        allDay: block.allDay,
        display: isEvent && (block.allDay || coversDays(block)) ? 'block' : 'list-item',
        startEditable: isMovable,
        durationEditable: isMovable && hasEdges,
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
