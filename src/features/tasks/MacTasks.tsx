import { useEffect, useRef, useState, type RefObject } from 'react'
import { useLocation, useNavigate } from 'react-router'
import type { View } from '../../../shared/calendarViews'
import { getLocalDate, type LocalDate } from '../../../shared/localTime'
import { NEW_TASK_PATH } from '../../../shared/newItemTimes'
import type { Shortcut } from '../../../shared/shortcuts'
import { useBelow, useIsOnCalendar, useLayer } from '../../app/layers'
import { SegmentedControl } from '../../components/SegmentedControl'
import { getDeviceTimezone } from '../../lib/timezone'
import { useToday } from '../../lib/useToday'
import { ChosenCalendar, useChosenCalendar } from '../calendar/mac/chosenCalendar'
import { MacShell } from '../calendar/mac/MacShell'
import { takeNextAction, useOpenItem } from '../calendar/mac/openItem'
import { getLastDay, getLastView } from '../calendar/mac/useLastView'
import { useMacFiles } from '../calendar/mac/useMacFiles'
import {
  goBackWith,
  isLeaving,
  queueShortcut,
  useFocusReturn,
  useOpenOnTop,
  usePageShortcuts,
  useRun,
} from '../calendar/mac/useMacPage'
import { getViewPath, readPathDay } from '../calendar/paths'
import { TaskList } from './TaskList'
import { TaskMenu } from './TaskMenu'
import { TASK_LISTS, type TaskListState } from './useTaskList'

const LINKS = 'li[data-entry]:not([data-ghost], [data-ghost] *) a'

interface Props {
  tasks: TaskListState
  /** What scrolls */
  main: RefObject<HTMLElement | null>
}

/** All tasks in the frame of the Mac calendar. An open one lies beside its row. */
export function MacTasks({ tasks, main }: Props) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const below = useBelow()
  const isOnCalendar = useIsOnCalendar()
  const { isTop, close } = useLayer()
  const openOnTop = useOpenOnTop()
  const openItem = useOpenItem()
  const { chosen, choose } = useChosenCalendar()
  // For the open item
  useMacFiles(true)
  const today = getLocalDate(useToday(), getDeviceTimezone())
  const lastDay = getLastDay()
  // After a reload, the page that Tasks was opened from still knows it.
  const date = (lastDay === undefined ? readPathDay(below, today) : lastDay) ?? today

  const openId = openItem?.entryId ?? null
  const [lastId, setLastId] = useState<string | null>(null)
  if (openId !== null && openId !== lastId) setLastId(openId)
  /** Where the open row is in the list, for when it leaves */
  const place = useRef(0)
  const getLinks = () => [...(main.current?.querySelectorAll<HTMLElement>(LINKS) ?? [])]
  useEffect(() => {
    if (openId === null) return
    const index = getLinks().findIndex(
      (link) => link.closest<HTMLElement>('li')?.dataset.entry === openId,
    )
    if (index >= 0) place.current = index
  })
  useFocusReturn(openItem, lastId, () => {
    const links = getLinks()
    return links[Math.min(place.current, links.length - 1)]
  })

  const show = (view: View, day: LocalDate) => {
    // The second one of two quick clicks
    if (!isLeaving(pathname)) void navigate(getViewPath(view, day))
  }
  const run = useRun({ show })
  useEffect(() => {
    if (isTop && !openItem && window.location.pathname === pathname) takeNextAction()?.()
  })

  usePageShortcuts((shortcut: Shortcut) => {
    switch (shortcut.type) {
      case 'view':
        show(shortcut.view, date)
        break
      case 'tasks':
        // Back to the place it was opened from, so that pressing it often leaves nothing in the history.
        if (isOnCalendar) goBackWith(close)
        else show(getLastView(below), date)
        break
      case 'today':
        show(getLastView(below), today)
        break
      case 'new':
        openOnTop(NEW_TASK_PATH)
        break
      case 'search':
        openOnTop('/search')
        break
      case 'escape':
        choose(null)
        break
      case 'next':
      case 'previous':
        // For the calendar, when it is not drawn yet. Tasks has no parts.
        if (isLeaving(pathname)) queueShortcut(shortcut)
        break
      // Nothing is selected here.
      case 'delete':
    }
  })

  return (
    <MacShell
      view={null}
      date={date}
      today={today}
      addPath={NEW_TASK_PATH}
      onSelectView={(view) => {
        run((now) => {
          now.show(view, date)
        })
      }}
      onSelectDate={(day) => {
        const view = getLastView(below)
        run((now) => {
          // A year has no days, so there the day opens.
          now.show(view === 'year' ? 'day' : view, day)
        })
      }}
      hasNoticesOnTop={false}
    >
      {/* Above the messages at the bottom, because the menu can be long. */}
      <div className="relative z-30 flex h-13 shrink-0 items-center justify-between gap-3 pr-3 pl-3.5">
        <h1 className="min-w-0 truncate text-[30px] leading-9 font-bold">Tasks</h1>
        <div className="flex shrink-0 gap-1.5">
          <div className="w-46">
            <SegmentedControl
              label="Show"
              options={TASK_LISTS}
              selected={tasks.name}
              onSelect={tasks.select}
              size="compact"
            />
          </div>
          <TaskMenu tasks={tasks} size="compact" />
        </div>
      </div>
      <main
        ref={main}
        className="min-h-0 flex-1 overflow-y-auto border-t border-mac-line-strong pb-4"
      >
        {/* Without a row of its own, nothing could stand out, and everything would fade. */}
        <ChosenCalendar value={chosen && tasks.categoryIds.has(chosen.id) ? chosen.id : null}>
          {/* Beside it is room for an open item. */}
          <div className={tasks.emptyText === null ? 'max-w-[860px]' : ''}>
            <TaskList tasks={tasks} size="compact" openId={openId} />
          </div>
        </ChosenCalendar>
      </main>
    </MacShell>
  )
}
