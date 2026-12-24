import { Clock, Repeat } from 'lucide-react'
import type { DayEntry } from '../../../../shared/calendarDays'
import { formatMinutes } from '../../../../shared/dateNames'
import type { TimelinePlace } from '../../../../shared/timelineLayout'
import { LayerLink } from '../../../components/LayerLink'
import type { VisibleItem } from '../../../data/visibleItems'
import { getItemStyle } from '../itemStyle'
import { getItemPath } from '../paths'
import { AllDayIcon, TaskCircle } from './ItemIcon'

type Entry = DayEntry<VisibleItem>

/** From this height on there is room for the time below the title. */
const TWO_LINES_HEIGHT = 40
const ROOMY_HEIGHT = 46

function getTime({ start, end }: Entry): string {
  return end === null
    ? formatMinutes(start)
    : `${formatMinutes(start)}\u2009–\u2009${formatMinutes(end)}`
}

const getTitleClass = ({ occurrence }: Entry, isStrong = false) =>
  `truncate font-semibold ${occurrence.completedAt === null ? '' : `line-through ${isStrong ? '' : 'text-label-2'}`}`

export function AllDayPill({
  entry,
  height,
  fontSize,
}: {
  entry: Entry
  height: number
  fontSize: number
}) {
  const { item, occurrence } = entry
  const isTask = item.kind === 'task'
  return (
    <li>
      <LayerLink
        to={getItemPath(item.id, occurrence.key)}
        style={{ ...getItemStyle(item.color), height, fontSize }}
        className={`flex items-center gap-1.5 rounded-full pr-1.5 pl-1 ${isTask ? 'press-row bg-task-fill' : 'press-item bg-(--item-fill) text-(--item-text)'}`}
      >
        {isTask ? (
          <TaskCircle isCompleted={occurrence.completedAt !== null} size={16} />
        ) : (
          <AllDayIcon size={16} />
        )}
        <span className={`min-w-0 flex-1 ${getTitleClass(entry)}`}>{item.title}</span>
        {item.rrule !== null && <Repeat aria-label="repeats" size={10} strokeWidth={2} />}
      </LayerLink>
    </li>
  )
}

interface Props {
  entry: Entry
  place: TimelinePlace
  top: number
  height: number
  fontSize: number
  /** In the details of an item, the blocks are not links. The strong one is the item itself. */
  look?: 'link' | 'plain' | 'strong'
}

/** An event, or a task at the time when it is due. */
export function TimelineBlock({ entry, place, top, height, fontSize, look = 'link' }: Props) {
  const { item, occurrence } = entry
  const isTask = item.kind === 'task'
  const isStrong = look === 'strong'
  const hasTwoLines = height >= TWO_LINES_HEIGHT
  let colors = 'bg-(--item-fill) text-(--item-text)'
  if (isStrong) colors = 'bg-(--item-strong) text-(--item-onStrong)'
  else if (isTask) colors = 'bg-task-fill'

  const className = `${isTask ? 'press-row' : 'press-item'} flex h-full overflow-hidden rounded-[4.5px] p-1 leading-[18px] ${colors} ${hasTwoLines ? '' : 'items-center py-0.5'}`
  const content = (
    <>
      {isTask && !isStrong && (
        <TaskCircle isCompleted={occurrence.completedAt !== null} size={14} />
      )}
      {!isTask && !isStrong && (
        <span aria-hidden className="w-[3px] shrink-0 self-stretch rounded-full bg-(--item-bar)" />
      )}
      <span
        className={`block min-w-0 flex-1 pl-[5px] ${hasTwoLines && height < ROOMY_HEIGHT ? '-mt-1' : ''}`}
      >
        <span className={`block ${getTitleClass(entry, isStrong)}`}>{item.title}</span>
        <span
          className={
            hasTwoLines ? 'flex items-center gap-0.5 pt-0.5 text-[11px] opacity-80' : 'sr-only'
          }
        >
          <Clock aria-hidden size={10} strokeWidth={2} className="shrink-0" />
          <span className="truncate">{getTime(entry)}</span>
        </span>
      </span>
    </>
  )
  return (
    <li
      style={{
        ...getItemStyle(item.color),
        top,
        height,
        fontSize,
        left: `${(place.column / place.columns) * 100}%`,
        width: `calc(${100 / place.columns}% - 1px)`,
      }}
      className="absolute"
    >
      {look === 'link' ? (
        <LayerLink to={getItemPath(item.id, occurrence.key)} className={className}>
          {content}
        </LayerLink>
      ) : (
        <div className={className}>{content}</div>
      )}
    </li>
  )
}
