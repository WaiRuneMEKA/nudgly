import { use, useLayoutEffect, useRef } from 'react'
import { NO_FILTER, getTaskDateText, type TaskCounts } from '../../../shared/taskList'
import { LayerLink } from '../../components/LayerLink'
import { useCalendarData } from '../../data/calendarData'
import { useRowMotion } from '../../lib/useRowMotion'
import { getItemStyle } from '../calendar/itemStyle'
import { ChosenCalendar } from '../calendar/mac/chosenCalendar'
import { getItemPath } from '../calendar/paths'
import { CompletionButton } from '../calendar/phone/CompletionButton'
import { AllDayIcon } from '../calendar/phone/ItemIcon'
import { changeTaskPreferences } from './taskPreferences'
import type { Row, TaskListState } from './useTaskList'

/** For a finger, or for a mouse in the text sizes of the Mac calendar */
export type TaskListSize = 'touch' | 'compact'

const STYLES: Record<TaskListSize, { heading: string; row: string; side: string; more: string }> = {
  touch: {
    heading: 'h-[35px] bg-bg pl-4 text-[16px] after:left-4',
    row: 'h-12 pl-5 [&+&]:before:inset-x-3',
    side: 'text-[15px]',
    more: 'h-11',
  },
  compact: {
    heading: 'h-8 bg-mac-weekday pl-3.5 text-[13px] after:left-3.5',
    row: 'h-8 pl-3.5 [&+&]:before:right-0 [&+&]:before:left-3.5',
    side: 'text-[13px]',
    more: 'h-8',
  },
}

const getCountName = ({ shown, hidden }: TaskCounts) =>
  `${shown} ${shown === 1 ? 'task' : 'tasks'}${hidden > 0 ? `, ${hidden} in hidden calendars` : ''}`

/** Such as "2 +1". Those of hidden calendars are apart and fainter. */
function Counts({ counts }: { counts: TaskCounts }) {
  const { shown, hidden } = counts
  // A group with nothing but events
  if (shown + hidden === 0) return null
  return (
    <>
      <span className="sr-only">, {getCountName(counts)}</span>
      <span aria-hidden className="ml-auto flex shrink-0 gap-2 pl-3 font-normal tabular-nums">
        {shown > 0 && <span className="text-label-2">{shown}</span>}
        {hidden > 0 && <span className="text-label-3">+{hidden}</span>}
      </span>
    </>
  )
}

interface RowProps {
  row: Row
  tasks: TaskListState
  categoryName: string
  size: TaskListSize
  isOpen: boolean
}

function TaskListRow({ row, tasks, categoryName, size, isOpen }: RowProps) {
  const chosenId = use(ChosenCalendar)
  const { item, occurrence, isOverdue, isHidden } = row
  const isTask = item.kind === 'task'
  const isCompleted = occurrence.completedAt !== null
  const date = getTaskDateText(occurrence.time, tasks.today, tasks.timezone)
  const isLate = isOverdue && !isCompleted
  const isChosen = item.category_id === chosenId
  let fade = isHidden ? '*:opacity-45' : ''
  // Those of a hidden calendar stand out too.
  if (chosenId !== null) fade = isChosen || isOpen ? '' : '*:opacity-30'
  return (
    <li
      data-entry={row.id}
      data-faded={(chosenId !== null && fade !== '') || undefined}
      style={getItemStyle(item.color)}
      // Not the row itself fades, because its motion does that.
      className={`relative flex items-center [--separator:var(--grid-line)] [&+&]:before:absolute [&+&]:before:top-0 [&+&]:before:hairline-t ${STYLES[size].row} ${size === 'compact' ? '*:transition-opacity *:duration-150' : ''} ${isOpen ? 'bg-control' : ''} ${fade}`}
    >
      {isTask && (
        <CompletionButton
          item={item}
          occurrence={occurrence}
          size={size}
          onToggle={() => {
            tasks.toggle(row)
          }}
        />
      )}
      <LayerLink
        to={getItemPath(item.id, occurrence.key)}
        className={`flex h-full min-w-0 flex-1 items-center pr-5 ${size === 'touch' ? 'press-row' : ''}`}
      >
        {!isTask && (
          // As wide as a circle, so that all titles start at the same place.
          <span aria-hidden className="flex w-5 shrink-0 justify-center">
            {occurrence.time?.allDay ? (
              <AllDayIcon size={size === 'touch' ? 20 : 16} />
            ) : (
              <span
                className={`w-[3.5px] rounded-full bg-(--item-bar) ${size === 'touch' ? 'h-7' : 'h-5'}`}
              />
            )}
          </span>
        )}
        <span
          className={`min-w-0 flex-1 truncate leading-[30px] font-semibold transition-colors duration-200 ${isTask ? '-ml-[5px]' : 'pl-[7px]'} ${isCompleted ? 'text-label-2 line-through' : ''}`}
        >
          {item.title}
        </span>
        <span
          className={`flex max-w-[60%] shrink-0 pl-3 whitespace-pre text-label-2 tabular-nums ${STYLES[size].side}`}
        >
          <span className="min-w-0 truncate">{categoryName}</span>
          {isHidden && <span className="sr-only">, hidden calendar</span>}
          {date !== '' && (
            <>
              <span className="shrink-0"> · </span>
              <span className={`shrink-0 ${isLate ? 'text-accent' : ''}`}>
                {isLate && <span className="sr-only">overdue </span>}
                {date}
              </span>
            </>
          )}
        </span>
      </LayerLink>
    </li>
  )
}

/** Goes away when it has done its work. The focus then goes on to the first row. */
function ClearFilterButton() {
  const button = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const own = button.current
    const list = own?.closest('[data-task-list]')
    return () => {
      if (document.activeElement !== own) return
      // The rows are there in a moment.
      queueMicrotask(() => {
        list
          ?.querySelector<HTMLElement>('li[data-entry]:not([data-ghost], [data-ghost] *) a')
          ?.focus({ preventScroll: true })
      })
    }
  }, [])
  return (
    <button
      ref={button}
      type="button"
      onClick={() => {
        // Safari does not do that.
        button.current?.focus({ preventScroll: true })
        changeTaskPreferences({ filter: NO_FILTER })
      }}
      className="press mx-auto flex h-11 items-center px-4 text-accent"
    >
      Clear Filter
    </button>
  )
}

interface Props {
  tasks: TaskListState
  size: TaskListSize
  /** The row whose item is open beside it, on a Mac */
  openId?: string | null
}

/** The groups with their rows, or why there are none. Lies in what scrolls. */
export function TaskList({ tasks, size, openId = null }: Props) {
  const { categories } = useCalendarData()
  const root = useRef<HTMLDivElement>(null)
  const { name: listName, groups, scope, emptyText } = tasks
  useRowMotion(root, scope, groups)
  const styles = STYLES[size]
  return (
    // Without the anchor, rows close up in the same way in all browsers.
    <div ref={root} data-task-list className="relative [overflow-anchor:none]">
      <p
        role="status"
        className={
          emptyText === null
            ? 'sr-only'
            : 'animate-appear px-5 pt-16 text-center text-[20px] text-label-2'
        }
      >
        {emptyText}
      </p>
      {tasks.isFilteredOut && <ClearFilterButton />}
      {groups.map(({ id, name, rows, counts }) => (
        <section
          key={id}
          aria-label={name ?? listName}
          className={`relative ${name === null ? '' : 'pb-4'}`}
        >
          {name !== null && (
            <h2
              className={`sticky top-0 z-[5] flex items-center pr-5 font-semibold uppercase after:absolute after:right-0 after:bottom-0 after:hairline-b ${styles.heading}`}
            >
              <span className="min-w-0 truncate leading-[30px]">{name}</span>
              <Counts counts={counts} />
            </h2>
          )}
          <ul>
            {rows.map((row) => (
              <TaskListRow
                key={row.id}
                row={row}
                tasks={tasks}
                categoryName={
                  categories.find((category) => category.id === row.item.category_id)?.name ?? ''
                }
                size={size}
                isOpen={row.id === openId}
              />
            ))}
          </ul>
        </section>
      ))}
      {tasks.hasMore && (
        <button
          type="button"
          onClick={tasks.showMore}
          className={`flex w-full items-center justify-center text-accent ${styles.more}`}
        >
          Show More
        </button>
      )}
    </div>
  )
}
