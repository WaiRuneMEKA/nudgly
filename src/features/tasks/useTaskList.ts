import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { showKept, takeRows, withKept, type KeptTask } from '../../../shared/keptTasks'
import { getLocalDate, type LocalDate } from '../../../shared/localTime'
import {
  getCompletedList,
  getToDoList,
  type TaskFilter,
  type TaskGroup,
  type TaskPreferences,
  type TaskRow,
} from '../../../shared/taskList'
import { useCalendarData } from '../../data/calendarData'
import { countReplacements } from '../../data/replacedOccurrences'
import type { VisibleItem } from '../../data/visibleItems'
import { useNotices, type Notice } from '../../lib/notices'
import { getDeviceTimezone } from '../../lib/timezone'
import { useNow } from '../../lib/useNow'
import { useTaskPreferences } from './taskPreferences'

export const TASK_LISTS = ['To Do', 'Completed'] as const
export type TaskListName = (typeof TASK_LISTS)[number]

export type Row = TaskRow<VisibleItem>

export interface TaskListState {
  name: TaskListName
  select: (name: TaskListName) => void
  /** The first rows, with those that were just tapped still in their place */
  groups: readonly TaskGroup<VisibleItem>[]
  /** The calendars that have a row in the whole list */
  categoryIds: ReadonlySet<string>
  hasMore: boolean
  showMore: () => void
  /** Changes when the whole list becomes another one, which needs no motion of its rows. */
  scope: string
  /** What to say when there are no rows, or null */
  emptyText: string | null
  /** Only the filter hides everything. */
  isFilteredOut: boolean
  preferences: TaskPreferences
  /** Without what no longer exists. Change this one, not the one in the preferences. */
  filter: TaskFilter
  toggle: (row: Row) => void
  today: LocalDate
  timezone: string
}

const ROWS_PER_PART = 100
/** How long a row stays after a tap on its circle, to be seen and tapped back */
const STAY_MS = 600
const UNDO_MS = 5000

const findRow = (scroller: Element, id: string) =>
  [...scroller.querySelectorAll<HTMLElement>('li[data-entry]:not([data-ghost], [data-ghost] *)')].find(
    ({ dataset }) => dataset.entry === id,
  )

/** The focus goes on to the next row before its own one leaves. */
function moveFocus(scroller: Element | null, id: string, name: TaskListName) {
  if (!scroller) return
  const row = findRow(scroller, id)
  if (!row?.contains(document.activeElement)) return
  const isCompleted = row.querySelector('[role=checkbox]')?.getAttribute('aria-checked') === 'true'
  if (isCompleted === (name === 'Completed')) return
  const circles = [
    ...scroller.querySelectorAll<HTMLElement>(
      '[role=checkbox]:not([data-ghost], [data-ghost] *)',
    ),
  ]
  const index = circles.findIndex((circle) => row.contains(circle))
  const next =
    circles[index + 1] ?? circles[index - 1] ?? scroller.closest<HTMLElement>('[data-layer]')
  next?.focus({ preventScroll: true })
}

/**
 * The list of the Tasks page, for both layouts. A row whose circle was tapped has its new state at once,
 * everywhere. Only its place in this list is kept for a moment.
 */
export function useTaskList(scroller: RefObject<HTMLElement | null>): TaskListState {
  const { allItems, categories, isReady, setCompleted } = useCalendarData()
  const notices = useNotices()
  const preferences = useTaskPreferences()
  const now = useNow()
  const timezone = getDeviceTimezone()
  const [name, setName] = useState<TaskListName>('To Do')
  const [limit, setLimit] = useState(ROWS_PER_PART)
  const [kept, setKept] = useState<readonly KeptTask[]>([])
  const timers = useRef(new Map<string, number>())
  const lastNotice = useRef<{ id: string; notice: Notice } | null>(null)

  useEffect(() => {
    const running = timers.current
    return () => {
      for (const timer of running.values()) window.clearTimeout(timer)
    }
  }, [])

  const items = useMemo(() => withKept(allItems, kept), [allItems, kept])
  // What is completed does not change with the time.
  const time = name === 'To Do' ? now : null
  const list = useMemo(
    () =>
      time
        ? getToDoList(items, categories, preferences, time, timezone)
        : getCompletedList(items, categories, preferences.filter, timezone),
    [items, categories, preferences, time, timezone],
  )
  const { groups, hasMore } = useMemo(
    () => takeRows(showKept(list.groups, kept, allItems), limit),
    [list, kept, allItems, limit],
  )
  const categoryIds = useMemo(
    () => new Set(list.groups.flatMap(({ rows }) => rows.map(({ item }) => item.category_id))),
    [list],
  )

  /** Starts anew with every tap on the same row. */
  const keep = (task: KeptTask) => {
    window.clearTimeout(timers.current.get(task.id))
    const timer = window.setTimeout(() => {
      timers.current.delete(task.id)
      moveFocus(scroller.current, task.id, name)
      setKept((tasks) => tasks.filter(({ id }) => id !== task.id))
    }, STAY_MS)
    timers.current.set(task.id, timer)
    setKept((tasks) => (tasks.some(({ id }) => id === task.id) ? tasks : [...tasks, task]))
  }

  const toggle = ({ id, item, occurrence: { key, completedAt } }: Row) => {
    const completed = completedAt === null
    // Of a row that is tapped back, or of the one that Undo brings back
    const firstTime = kept.find((task) => task.id === id)?.before?.completed_at ?? completedAt
    const time = firstTime === null ? {} : { completedAt: firstTime }
    const before = item.states.find(({ occurrence_key }) => occurrence_key === key)
    const task = { id, itemId: item.id, key, before }
    keep(task)
    const since = countReplacements()
    setCompleted({ itemId: item.id, key, completed, ...(completed && time) })
    if (completed === (name === 'Completed')) {
      // It was tapped back, so there is nothing to undo any more.
      const last = lastNotice.current
      if (last?.id === id && notices.get() === last.notice) notices.dismiss()
      return
    }
    const notice: Notice = {
      text: completed ? 'Completed' : 'Moved to To Do',
      action: {
        label: 'Undo',
        onPress: () => {
          // The answer to a tap shows a moment later. Until then, the row must not leave.
          if (timers.current.has(id)) keep(task)
          setCompleted(
            { itemId: item.id, key, completed: !completed, ...(!completed && time) },
            since,
          )
        },
      },
      lastsMs: UNDO_MS,
    }
    lastNotice.current = { id, notice }
    notices.show(notice)
  }

  const isEmpty = isReady && list.groups.length === 0
  const isFilteredOut = isEmpty && list.filteredOut > 0
  const noTasks = name === 'To Do' ? 'No Tasks' : 'No Completed Tasks'
  return {
    name,
    select(next) {
      if (next === name) return
      for (const timer of timers.current.values()) window.clearTimeout(timer)
      timers.current.clear()
      setKept([])
      setLimit(ROWS_PER_PART)
      setName(next)
      scroller.current?.scrollTo({ top: 0, behavior: 'instant' })
    },
    groups,
    categoryIds,
    hasMore,
    showMore: () => {
      setLimit(limit + ROWS_PER_PART)
    },
    scope: `${name} ${JSON.stringify(preferences)}`,
    emptyText: isFilteredOut ? 'No Matching Tasks' : isEmpty ? noTasks : null,
    isFilteredOut,
    preferences,
    // Before the calendar was loaded, nothing seems to exist.
    filter: isReady ? list.filter : preferences.filter,
    toggle,
    today: getLocalDate(now, timezone),
    timezone,
  }
}
