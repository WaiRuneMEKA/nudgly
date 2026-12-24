import type { ReactNode } from 'react'
import { formatMinutes } from '../../../../shared/dateNames'
import type { DayEntry } from '../../../../shared/calendarDays'
import type { Occurrence } from '../../../../shared/recurrence'
import { LayerLink } from '../../../components/LayerLink'
import type { VisibleItem } from '../../../data/visibleItems'
import { getItemStyle } from '../itemStyle'
import { getItemPath } from '../paths'
import { CompletionButton } from './CompletionButton'
import { AllDayIcon } from './ItemIcon'
import { getRowHeight, ROW_HEIGHT } from './sizes'

type Entry = DayEntry<VisibleItem>

/** The time of a day in the middle or at the end of a longer event starts with "ends". */
function Times({ entry: { isAllDay, start, end, startsBefore } }: { entry: Entry }) {
  if (isAllDay) return 'all-day'
  if (end === null) return formatMinutes(start)
  return (
    <span className="flex flex-col">
      <span>{startsBefore ? 'ends' : formatMinutes(start)}</span>
      <span className={startsBefore ? '' : 'text-label-2'}>
        <span className="sr-only">to </span>
        {formatMinutes(end)}
      </span>
    </span>
  )
}

interface RowProps {
  item: VisibleItem
  occurrence: Occurrence
  height: number
  /** In front of an event */
  mark?: ReactNode
  /** With a start and an end */
  isHigh?: boolean
  time?: ReactNode
}

function Row({ item, occurrence, height, mark, isHigh, time }: RowProps) {
  const isTask = item.kind === 'task'
  const isCompleted = occurrence.completedAt !== null
  return (
    <li
      style={{ ...getItemStyle(item.color), height }}
      className="relative flex items-center pl-5 [--separator:var(--grid-line)] [&+&]:before:absolute [&+&]:before:inset-x-3 [&+&]:before:top-0 [&+&]:before:hairline-t"
    >
      {isTask && <CompletionButton item={item} occurrence={occurrence} />}
      <LayerLink
        to={getItemPath(item.id, occurrence.key)}
        className={`press-row flex h-full min-w-0 flex-1 pr-5 ${isHigh ? 'items-start pt-3' : 'items-center'}`}
      >
        {mark}
        <span
          className={`min-w-0 flex-1 truncate leading-[26px] font-semibold transition-colors duration-200 ${isTask ? '-ml-[5px]' : 'pl-[7px]'} ${isCompleted ? 'text-label-2 line-through' : ''}`}
        >
          {item.title}
        </span>
        <span className={`pl-2 text-right text-[15px] tabular-nums ${isHigh ? 'pt-0.5' : ''}`}>
          {time}
        </span>
      </LayerLink>
    </li>
  )
}

/** One entry in the list of a day. */
export function ItemRow({ entry }: { entry: Entry }) {
  const { item, occurrence, isAllDay, end } = entry
  return (
    <Row
      item={item}
      occurrence={occurrence}
      height={getRowHeight(entry)}
      isHigh={!isAllDay && end !== null}
      mark={
        item.kind === 'event' &&
        (isAllDay ? (
          <AllDayIcon size={20} />
        ) : (
          <span aria-hidden className="h-[45px] w-[3.5px] shrink-0 rounded-full bg-(--item-bar)" />
        ))
      }
      time={<Times entry={entry} />}
    />
  )
}

/** A task without a date. */
export function UndatedRow({ item, occurrence }: { item: VisibleItem; occurrence: Occurrence }) {
  return <Row item={item} occurrence={occurrence} height={ROW_HEIGHT} />
}
