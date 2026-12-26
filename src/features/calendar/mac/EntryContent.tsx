import type { EventDisplayInfo } from '@fullcalendar/react'
import { CalendarDays, Clock, Repeat } from 'lucide-react'
import { use } from 'react'
import { formatClock, getMinutes } from '../../../../shared/dateNames'
import { useCalendarData } from '../../../data/calendarData'
import { getItemStyle } from '../itemStyle'
import { AllDayIcon, TaskCircle } from '../phone/ItemIcon'
import { ChosenCalendar } from './chosenCalendar'
import { isInColumn, isPill, isStored, type Entry } from './gridEntries'

/** The circle of a task. A click completes it, or opens it again. */
function TaskButton({ entry, size }: { entry: Entry; size: number }) {
  const { setCompleted } = useCalendarData()
  const { item, occurrence } = entry
  const isCompleted = occurrence.completedAt !== null
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={isCompleted}
      aria-label={`Completed: ${item.title}`}
      disabled={!isStored(item)}
      onClick={() => {
        setCompleted({
          itemId: item.id,
          key: occurrence.key,
          completed: !isCompleted,
        })
      }}
      onKeyDown={(event) => {
        // The item around it would open.
        event.stopPropagation()
      }}
      className="-m-1 flex shrink-0 rounded-full p-1"
    >
      <TaskCircle isCompleted={isCompleted} size={size} />
    </button>
  )
}

const toClock = (date: Date | null) =>
  date === null ? '' : formatClock(getMinutes(date.getTime()))

interface Props {
  info: EventDisplayInfo
  isSelected: boolean
}

function Pill({ info, entry, isSelected }: Props & { entry: Entry }) {
  const weight = info.view.type.startsWith('timeGrid') ? 'font-semibold' : 'font-medium'
  const { item } = entry
  return (
    <>
      {isSelected ? (
        <CalendarDays aria-hidden size={14} strokeWidth={2} className="shrink-0 p-px" />
      ) : (
        <AllDayIcon size={14} />
      )}
      <span className={`min-w-0 flex-1 truncate ${weight}`}>{item.title}</span>
      {item.rrule !== null && (
        <Repeat aria-label="repeats" size={10} strokeWidth={2} className="shrink-0" />
      )}
    </>
  )
}

function Line({ entry, time }: { entry: Entry; time: string }) {
  const { item, occurrence } = entry
  const isCompleted = occurrence.completedAt !== null
  return (
    <>
      {item.kind === 'task' ? (
        <TaskButton entry={entry} size={11} />
      ) : (
        <span aria-hidden className="ml-[2px] h-3 w-[3px] shrink-0 rounded-full bg-(--item-bar)" />
      )}
      <span
        className={`min-w-0 flex-1 truncate font-medium ${isCompleted ? 'line-through opacity-60' : ''}`}
      >
        {item.title}
      </span>
      {time !== '' && (
        <span className="shrink-0 text-[10.5px] tabular-nums opacity-60">{time}</span>
      )}
    </>
  )
}

function TimelineContent({ info, isSelected }: Props) {
  const entry = info.event.extendedProps.entry as Entry | undefined
  const isTask = entry?.item.kind === 'task'
  const isCompleted = entry !== undefined && entry.occurrence.completedAt !== null
  // The real end can read differently from the drawn one, when the clocks go back.
  const end =
    entry && !info.isMirror && !entry.occurrence.time.allDay && !entry.endsAfter
      ? formatClock(entry.end ?? 0)
      : toClock(info.event.end)
  const start = toClock(info.event.start)
  const time = isTask ? start : `${start}\u2009–\u2009${end}`
  return (
    <>
      {entry && isTask && <TaskButton entry={entry} size={14} />}
      {entry && !isTask && !isSelected && (
        <span aria-hidden className="w-[3px] shrink-0 self-stretch rounded-full bg-(--item-bar)" />
      )}
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate font-semibold ${isCompleted ? 'line-through opacity-60' : ''}`}
        >
          {entry?.item.title ?? 'New Event'}
        </span>
        <span
          className={info.isShort ? 'sr-only' : 'flex items-center gap-0.5 text-[11px] opacity-80'}
        >
          <Clock aria-hidden size={10} strokeWidth={2} className="shrink-0" />
          <span className="truncate tabular-nums">{time}</span>
        </span>
      </span>
    </>
  )
}

/**
 * What an event of FullCalendar shows. The element of an occurrence can be found by its data-entry,
 * which is the id of the item and the key of the occurrence.
 */
export function EntryContent({ info, isSelected }: Props) {
  const entry = info.event.extendedProps.entry as Entry | undefined
  const chosenId = use(ChosenCalendar)
  const isChosen = chosenId !== null && entry?.item.category_id === chosenId
  const isFaded = chosenId !== null && entry !== undefined && !isChosen && !isSelected && !info.isMirror
  const isColumn = isInColumn(info)
  const isFilled = isColumn || isPill(info)
  let colors = ''
  if (isSelected) colors = 'bg-(--item-strong) text-(--item-onStrong)'
  else if (isFilled) {
    colors = entry?.item.kind === 'event' ? 'bg-(--item-fill) text-(--item-text)' : 'bg-task-fill'
  }
  // A line stands out like the others with a color of their own.
  else if (isChosen) colors = 'bg-(--item-fill) text-(--item-text)'
  let shape = 'items-center gap-1 rounded-[3px] pr-[3px] pl-px'
  if (isColumn) {
    shape = `gap-1 rounded-[4px] px-1 ${info.isShort ? 'items-center' : 'py-0.5'}`
  } else if (isFilled) {
    shape = `items-center gap-1 pr-1.5 pl-px ${info.isStart ? 'rounded-l-full' : ''} ${info.isEnd ? 'rounded-r-full' : ''}`
  }
  return (
    <div
      data-entry={entry?.id}
      data-selected={isSelected || undefined}
      style={entry && getItemStyle(entry.item.color)}
      data-faded={isFaded || undefined}
      className={`flex h-full w-full min-w-0 transition-opacity duration-150 ${isFaded ? 'opacity-30' : ''} ${shape} ${colors}`}
    >
      {isColumn && <TimelineContent info={info} isSelected={isSelected} />}
      {!isColumn && entry && isFilled && <Pill info={info} entry={entry} isSelected={isSelected} />}
      {!isColumn && entry && !isFilled && (
        <Line entry={entry} time={info.event.allDay ? '' : toClock(info.event.start)} />
      )}
    </div>
  )
}
