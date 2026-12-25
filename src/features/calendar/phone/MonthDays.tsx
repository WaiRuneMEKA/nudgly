import { memo, useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { getDayEntries, type DayEntry } from '../../../../shared/calendarDays'
import { formatFullDate, formatMonthAndYear, getDayNumber } from '../../../../shared/dateNames'
import type { LocalDate } from '../../../../shared/localTime'
import { getMonthEnd, getMonthStart, getMonthWeeks } from '../../../../shared/monthGrid'
import { WEEKDAYS } from '../../../../shared/weekdays'
import { LayerLink } from '../../../components/LayerLink'
import { useCalendarData } from '../../../data/calendarData'
import type { VisibleItem } from '../../../data/visibleItems'
import { getItemStyle } from '../itemStyle'
import { getDayPath, getItemPath } from '../paths'
import { getRowName } from './calendarMotion'
import { AllDayIcon, TaskCircle } from './ItemIcon'
import { WEEK_HEIGHTS, type MonthStyle } from './sizes'

const MAX_DOTS = 5
const MAX_BARS = 3
const MAX_LABELS = 3

type Entry = DayEntry<VisibleItem>

const isTask = ({ item }: Entry) => item.kind === 'task'

function Dots({ entries }: { entries: readonly Entry[] }) {
  return (
    <span className="flex h-1.5 overflow-hidden rounded-full">
      {entries.slice(0, MAX_DOTS).map((entry) => (
        <span
          key={entry.id}
          style={getItemStyle(entry.item.color)}
          className={`w-1.5 ${isTask(entry) ? 'bg-task-dot' : 'bg-(--item-dot)'}`}
        />
      ))}
    </span>
  )
}

function Bars({ entries }: { entries: readonly Entry[] }) {
  return (
    <span className="flex w-full flex-col gap-[3px] pr-[2.5px] pl-[1.5px]">
      {entries.slice(0, MAX_BARS).map((entry) => (
        <span
          key={entry.id}
          style={getItemStyle(entry.item.color)}
          className={`h-1.5 rounded-full ${isTask(entry) ? 'bg-task-dot' : 'bg-(--item-dot)'}`}
        />
      ))}
    </span>
  )
}

function Label({ entry }: { entry: Entry }) {
  const { item, isAllDay, occurrence } = entry
  const isCompleted = occurrence.completedAt !== null
  const isRound = isAllDay || isTask(entry)
  return (
    <LayerLink
      to={getItemPath(item.id, occurrence.key)}
      style={getItemStyle(item.color)}
      className={`relative flex h-4 items-center overflow-hidden ${isRound ? 'gap-1 rounded-full pl-[2px]' : 'rounded-[3px] pl-[2.5px]'} ${isTask(entry) ? 'press-row bg-task-fill text-label' : 'press-item bg-(--item-fill) text-(--item-text)'}`}
    >
      {isTask(entry) ? (
        <TaskCircle isCompleted={isCompleted} size={11} />
      ) : (
        isAllDay && <AllDayIcon size={12} />
      )}
      <span
        className={`min-w-0 flex-1 overflow-hidden text-[11px] leading-4 font-semibold whitespace-nowrap fade-end ${isCompleted ? 'text-label-2 line-through' : ''}`}
      >
        {item.title}
      </span>
    </LayerLink>
  )
}

function Labels({ entries }: { entries: readonly Entry[] }) {
  // The last line counts the entries that do not fit.
  const shown = entries.length > MAX_LABELS ? entries.slice(0, MAX_LABELS - 1) : entries
  return (
    <span className="flex w-full flex-col gap-[3px] pr-[2.5px] pl-[1.5px]">
      {shown.map((entry) => (
        <Label key={entry.id} entry={entry} />
      ))}
      {shown.length < entries.length && (
        <span className="pl-[2.5px] text-left text-[11px] leading-4 font-medium text-label-2">
          +{entries.length - shown.length}
        </span>
      )}
    </span>
  )
}

function getMark(style: MonthStyle, entries: readonly Entry[]): ReactNode {
  if (entries.length === 0) return null
  if (style === 'stacked') return <Bars entries={entries} />
  if (style === 'details') return <Labels entries={entries} />
  return <Dots entries={entries} />
}

/** Such as "Wednesday, December 23, 2026, 2 items". */
function getDayName(date: LocalDate, entries: readonly Entry[], style: MonthStyle): string {
  if (entries.length === 0) return formatFullDate(date)
  const count = `${entries.length} ${entries.length === 1 ? 'item' : 'items'}`
  const titles = style === 'details' ? `: ${entries.map(({ item }) => item.title).join(', ')}` : ''
  return `${formatFullDate(date)}, ${count}${titles}`
}

interface DayProps {
  date: LocalDate
  isWeekend: boolean
  isToday: boolean
  style: MonthStyle
  entries: readonly Entry[]
  /** Only in the list view, where a tap selects the day instead of opening it. */
  isSelected: boolean
  onSelect: ((date: LocalDate) => void) | undefined
}

function Day({ date, isWeekend, isToday, style, entries, isSelected, onSelect }: DayProps) {
  const isList = style === 'list'
  const hasCircle = isList ? isSelected : isToday
  let color = isWeekend ? 'text-label-2' : 'text-label'
  if (isToday) color = hasCircle ? 'bg-accent text-on-accent' : 'text-accent'
  else if (hasCircle) color = 'bg-label text-bg'

  const content = (
    <>
      <span
        data-part="number"
        className={`flex items-center justify-center rounded-full text-[18px] transition-colors duration-200 ${isList ? 'mt-1 size-[30px]' : 'mt-2 size-10'} ${isWeekend && !hasCircle ? 'font-medium' : 'font-semibold'} ${color}`}
      >
        {getDayNumber(date)}
      </span>
      <span
        data-part="marks"
        className={`flex w-full justify-center ${isList ? 'mt-1' : 'mt-[7px]'}`}
      >
        {getMark(style, entries)}
      </span>
    </>
  )
  const props = {
    'aria-label': getDayName(date, entries, style),
    'aria-current': isToday ? ('date' as const) : undefined,
    className: 'flex min-w-0 flex-col items-center',
  }
  if (style === 'details') {
    // The names are links of their own, so the link of the day lies below them.
    const { className, ...link } = props
    return (
      <div className={`relative ${className}`}>
        <Link to={getDayPath(date)} {...link} className="absolute inset-0" />
        {content}
      </div>
    )
  }
  return onSelect ? (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={() => {
        onSelect(date)
      }}
      {...props}
    >
      {content}
    </button>
  ) : (
    <Link to={getDayPath(date)} {...props}>
      {content}
    </Link>
  )
}

interface Props {
  index: number
  style: MonthStyle
  today: LocalDate
  timezone: string
  selected?: LocalDate | undefined
  onSelect?: (date: LocalDate) => void
}

/** The weeks of one month. */
export const MonthDays = memo(function MonthDays({
  index,
  style,
  today,
  timezone,
  selected,
  onSelect,
}: Props) {
  const { items } = useCalendarData()
  const entries = useMemo(
    () =>
      getDayEntries(items, {
        from: getMonthStart(index),
        to: getMonthEnd(index),
        timezone,
      }),
    [items, index, timezone],
  )
  return (
    <div role="group" data-month={index} aria-label={formatMonthAndYear(getMonthStart(index))}>
      {getMonthWeeks(index).map((week, number) => {
        const first = week.findIndex((date) => date !== null)
        const last = week.findLastIndex((date) => date !== null)
        return (
          <div
            key={number}
            data-row={getRowName(index, number)}
            className="relative grid grid-cols-7"
            style={{ height: WEEK_HEIGHTS[style] }}
          >
            {/* The line stops where the month does. */}
            <div
              aria-hidden
              data-part="line"
              className="absolute top-0 h-px bg-grid-line"
              style={{
                left: `${(first / 7) * 100}%`,
                right: `${((6 - last) / 7) * 100}%`,
              }}
            />
            {week.map((date, weekday) =>
              date === null ? (
                <span key={weekday} />
              ) : (
                <Day
                  key={weekday}
                  date={date}
                  isWeekend={WEEKDAYS[weekday]?.isWeekend ?? false}
                  isToday={date === today}
                  style={style}
                  entries={entries.get(date) ?? []}
                  isSelected={date === selected}
                  onSelect={onSelect}
                />
              ),
            )}
          </div>
        )
      })}
    </div>
  )
})
