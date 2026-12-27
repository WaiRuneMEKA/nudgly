import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { getViewTitle, moveView, type View } from '../../../shared/calendarViews'
import type { LocalDate } from '../../../shared/localTime'
import { getMonthIndex } from '../../../shared/monthGrid'
import type { NewItemTimes } from '../../../shared/newItemTimes'
import type { Shortcut } from '../../../shared/shortcuts'
import { WEEKDAYS } from '../../../shared/weekdays'
import { useLayer } from '../../app/layers'
import { useCalendarData } from '../../data/calendarData'
import { useDeleteItem } from '../../data/useDeleteItem'
import { ChosenCalendar, useChosenCalendar } from './mac/chosenCalendar'
import { DayPanel } from './mac/DayPanel'
import type { Entry } from './mac/gridEntries'
import { MacShell } from './mac/MacShell'
import {
  findEntryElements,
  getOpenItem,
  isInSight,
  takeNextAction,
  useOpenItem,
} from './mac/openItem'
import { TitleBar } from './mac/Toolbar'
import { rememberDay, useLastView } from './mac/useLastView'
import { useMacFiles } from './mac/useMacFiles'
import {
  queueShortcut,
  useFocusReturn,
  useOpenOnTop,
  usePageShortcuts,
  useRun,
} from './mac/useMacPage'
import { ShownMonth, useShownDate } from './mac/useShownDate'
import { YearView } from './mac/YearView'
import { getItemPath, getNewItemPath, getTimedItemPath, getViewPath } from './paths'

function MonthHeader() {
  return (
    <ul
      aria-label="Days of the week"
      className="grid h-[33px] shrink-0 grid-cols-7 items-center border-b border-mac-line-strong text-right text-[16px]"
    >
      {WEEKDAYS.map((day) => (
        <li key={day.name} className={`pr-2.5 ${day.isWeekend ? 'text-label-2' : ''}`}>
          <span aria-hidden>{day.short}</span>
          <span className="sr-only">{day.name}</span>
        </li>
      ))}
    </ul>
  )
}

interface Props {
  /** Missing at "/", which shows the view that was open last */
  view: View | undefined
  /** From the address: the selected day, or a day of the year to show. */
  date: LocalDate
  today: LocalDate
  timezone: string
}

/** Whether a key means the selected item: it can be seen, and has the focus or nothing has it. */
function isMeant(elements: HTMLElement[]): boolean {
  const { activeElement } = document
  const visible = elements.filter(isInSight)
  if (activeElement === null || activeElement.matches('body, [data-layer]')) return visible.length > 0
  const button = activeElement.closest('[role=button]')
  return visible.some((element) => button?.contains(element) === true)
}

export function MacCalendar({ view: addressView, date: addressDate, today, timezone }: Props) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const openOnTop = useOpenOnTop()
  const { isTop } = useLayer()
  const { items } = useCalendarData()
  const deleteItem = useDeleteItem()
  const lastView = useLastView(addressView)
  const openItem = useOpenItem()
  // A year has no items, so the month of the open one shows instead.
  const view = lastView === 'year' && openItem ? 'month' : lastView
  const { target, date, isScrolling, onShowWeeks, onFollow, goToMonth } = useShownDate(
    lastView,
    view,
    addressDate,
    openItem,
    today,
  )
  const { files } = useMacFiles(view !== 'year')
  const Grid = files?.EventGrid
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const openId = openItem?.entryId ?? null
  if (openId !== null && openId !== selectedId) setSelectedId(openId)
  /** Its items stand out. */
  const { chosen, choose } = useChosenCalendar()
  const [scrollCount, setScrollCount] = useState(0)

  useEffect(() => {
    rememberDay(date, today)
  }, [date, today])

  const show = (nextView: View, nextDate: LocalDate) => {
    const path = getViewPath(nextView, nextDate)
    if (path === getViewPath(lastView, addressDate)) {
      // The month can be scrolled away from it.
      goToMonth()
      return
    }
    // Going back leaves a view, it does not go through all the days that it has shown.
    void navigate(path, { replace: nextView === lastView })
  }
  const actions = {
    show,
    step: (direction: 1 | -1) => {
      // Every step counts, however quickly they come.
      if (window.location.pathname === pathname) {
        show(view, moveView(view, date, direction, today))
      } else queueShortcut({ type: direction === 1 ? 'next' : 'previous' })
    },
    goToToday: () => {
      show(view, today)
      setScrollCount((count) => count + 1)
    },
    /** The one place that opens an item. Its element can be found by its data-entry. */
    openEntry: ({ id, item, occurrence }: Entry) => {
      if (!openOnTop(getItemPath(item.id, occurrence.key))) return
      setSelectedId(id)
    },
    openOnTop,
  }
  const run = useRun(actions)
  useEffect(() => {
    // An item that was just opened has its own address already.
    if (!isTop || openItem || window.location.pathname !== pathname) return
    const path = getViewPath(lastView, date)
    if (path === getViewPath(lastView, addressDate)) {
      takeNextAction()?.()
    } else if (!isScrolling) {
      // The address follows first, so that going back leads here again.
      onFollow(date)
      void navigate(path, { replace: true })
    }
  })

  useFocusReturn(openItem, selectedId)

  /** From the small months. A year has no days, so there the day opens. */
  const selectDate = (day: LocalDate) => {
    run((now) => {
      now.show(view === 'year' ? 'day' : view, day)
    })
  }
  const step = (direction: 1 | -1) => {
    run((now) => {
      now.step(direction)
    })
  }
  const goToToday = () => {
    run((now) => {
      now.goToToday()
    })
  }
  const deleteSelected = () => {
    if (selectedId === null || !isMeant(findEntryElements(selectedId))) return
    const item = items.find(({ id }) => id === selectedId.split(' ')[0])
    // Series can be deleted when the app asks which occurrences are meant.
    if (item?.rrule !== null) return
    setSelectedId(null)
    void deleteItem(item)
  }

  const handleShortcut = (shortcut: Shortcut) => {
    switch (shortcut.type) {
      case 'view':
        show(shortcut.view, date)
        break
      case 'new':
        actions.openOnTop(getNewItemPath(date))
        break
      case 'today':
        actions.goToToday()
        break
      case 'previous':
        actions.step(-1)
        break
      case 'next':
        actions.step(1)
        break
      case 'search':
        actions.openOnTop('/search')
        break
      case 'delete':
        deleteSelected()
        break
      case 'escape':
        if (selectedId === null) choose(null)
        else setSelectedId(null)
    }
  }
  usePageShortcuts(handleShortcut)

  // They stay the same, so that the calendar is not drawn again while a month is scrolled.
  const latestRun = useRef(run)
  useLayoutEffect(() => {
    latestRun.current = run
  })
  const openFromGrid = useCallback((entry: Entry) => {
    // A click on the open item changes nothing.
    if (entry.id === getOpenItem()?.entryId) return
    latestRun.current((now) => {
      now.openEntry(entry)
    })
  }, [])
  const createFromGrid = useCallback((times: NewItemTimes) => {
    latestRun.current((now) => {
      now.openOnTop(getTimedItemPath(times))
    })
  }, [])
  const deselect = useCallback(() => {
    setSelectedId(null)
  }, [])

  const isDay = view === 'day'
  return (
    <MacShell
      view={view}
      date={date}
      today={today}
      addPath={getNewItemPath(date)}
      onSelectView={(next) => {
        run((now) => {
          now.show(next, date)
        })
      }}
      onSelectDate={selectDate}
      hasNoticesOnTop={view === 'month'}
    >
      <TitleBar view={view} date={date} onStep={step} onToday={goToToday} />
      {isDay && <DayPanel date={date} today={today} onSelectDate={selectDate} />}
      <main className={`flex min-h-0 flex-1 flex-col ${isDay ? '@4xl:mr-[387px]' : ''}`}>
        {view === 'month' && <MonthHeader />}
        {isDay && (
          <p className="h-[38px] shrink-0 border-b border-mac-line-strong px-3.5 pt-1 text-[19px]">
            {getViewTitle(view, date).weekday}
          </p>
        )}
        {view === 'year' ? (
          <YearView
            date={date}
            today={today}
            onOpenMonth={(first) => {
              show('month', first)
            }}
            onOpenDay={(day) => {
              show('day', day)
            }}
          />
        ) : (
          Grid && (
            // Without the items of a hidden calendar, there is nothing to stand out from.
            <ChosenCalendar value={chosen?.is_visible ? chosen.id : null}>
              <ShownMonth value={getMonthIndex(date)}>
                <Grid
                  // The current time is drawn anew in another timezone.
                  key={`${view} ${timezone}`}
                  view={view}
                  date={target.date}
                  request={target.request}
                  today={today}
                  timezone={timezone}
                  selectedId={selectedId}
                  scrollCount={scrollCount}
                  isActive={isTop}
                  onOpen={openFromGrid}
                  onDeselect={deselect}
                  onCreate={createFromGrid}
                  onShowWeeks={onShowWeeks}
                />
              </ShownMonth>
            </ChosenCalendar>
          )
        )}
      </main>
    </MacShell>
  )
}
