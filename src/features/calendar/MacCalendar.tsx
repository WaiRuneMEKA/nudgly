import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { getViewTitle, moveView, type View } from '../../../shared/calendarViews'
import type { LocalDate } from '../../../shared/localTime'
import type { Shortcut } from '../../../shared/shortcuts'
import { WEEKDAYS } from '../../../shared/weekdays'
import { useLayer, useStateOnTop } from '../../app/layers'
import { NoticeLine } from '../../components/NoticeBar'
import { useCalendarData } from '../../data/calendarData'
import { useDeleteItem } from '../../data/useDeleteItem'
import { useWaitingUpdate } from '../../lib/updaterContext'
import { DayPanel } from './mac/DayPanel'
import { getRange, type Entry } from './mac/gridEntries'
import {
  closeOpenItemFor,
  findEntryElements,
  isInSight,
  takeNextAction,
  useOpenItem,
  type OpenItem,
} from './mac/openItem'
import { Sidebar } from './mac/Sidebar'
import { SidebarButton, TitleBar, Toolbar } from './mac/Toolbar'
import { useHeldKeys } from './mac/useHeldKeys'
import { useLastView } from './mac/useLastView'
import { useMacFiles } from './mac/useMacFiles'
import { useShortcuts } from './mac/useShortcuts'
import { useSidebar } from './mac/useSidebar'
import { useWheelSteps } from './mac/useWheelSteps'
import { YearView } from './mac/YearView'
import { getItemPath, getNewItemPath, getTimedItemPath, getViewPath } from './paths'
import { Notices } from './phone/PhoneShell'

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

/**
 * The day that the calendar shows. An open item takes it along when it is on another page, and it stays
 * there when the item closes.
 */
function useShownDate(view: View, date: LocalDate, openItem: OpenItem | null) {
  const [moved, setMoved] = useState<{ from: LocalDate; to: LocalDate } | null>(null)
  if (openItem) {
    const { from, to } = getRange(view === 'year' ? 'month' : view, date)
    const { days } = openItem
    const target = days && (days.last < from || days.first > to) ? days.first : null
    const isKnown = moved?.from === date && moved.to === target
    if (target === null ? moved !== null : !isKnown) {
      setMoved(target === null ? null : { from: date, to: target })
    }
  } else if (
    moved &&
    // The address has followed, or it cannot say more: a year stands for all of its days.
    (moved.from !== date || getViewPath(view, moved.to) === getViewPath(view, date))
  ) {
    setMoved(null)
  }
  return moved?.from === date ? moved.to : date
}

/** Whether a key means the selected item: it has the focus, or nothing has it and the item can be seen. */
function isMeant(elements: HTMLElement[]): boolean {
  const { activeElement } = document
  if (activeElement === null || activeElement.matches('body, [data-layer]')) {
    return elements.some(isInSight)
  }
  const button = activeElement.closest('[role=button]')
  return elements.some((element) => button?.contains(element) === true)
}

export function MacCalendar({ view: addressView, date: addressDate, today, timezone }: Props) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const stateOnTop = useStateOnTop()
  const { isTop } = useLayer()
  const { items } = useCalendarData()
  const deleteItem = useDeleteItem()
  const sidebar = useSidebar()
  const lastView = useLastView(addressView)
  const openItem = useOpenItem()
  // A year has no items, so the month of the open one shows instead.
  const view = lastView === 'year' && openItem ? 'month' : lastView
  const date = useShownDate(lastView, addressDate, openItem)
  const { files, hasFailed, canRetry, retry } = useMacFiles(view !== 'year')
  const Grid = files?.EventGrid
  const update = useWaitingUpdate()
  useHeldKeys()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const openId = openItem?.entryId ?? null
  if (openId !== null && openId !== selectedId) setSelectedId(openId)
  const [scrollCount, setScrollCount] = useState(0)
  const content = useRef<HTMLDivElement>(null)

  const show = (nextView: View, nextDate: LocalDate) => {
    const path = getViewPath(nextView, nextDate)
    if (path === getViewPath(lastView, addressDate)) return
    // Going back leaves a view, it does not go through all the days that it has shown.
    void navigate(path, { replace: nextView === lastView })
  }
  const actions = {
    show,
    step: (direction: 1 | -1) => {
      show(view, moveView(view, date, direction, today))
    },
    goToToday: () => {
      show(view, today)
      setScrollCount((count) => count + 1)
    },
    /** The one place that opens an item. Its element can be found by its data-entry. */
    openEntry: ({ id, item, occurrence }: Entry) => {
      setSelectedId(id)
      void navigate(getItemPath(item.id, occurrence.key), { state: stateOnTop })
    },
    openOnTop: (path: string) => {
      void navigate(path, { state: stateOnTop })
    },
  }
  type Actions = typeof actions
  const latest = useRef<Actions>(actions)
  useLayoutEffect(() => {
    latest.current = actions
  })
  /** An open item is saved and closed first. It stays open when that fails, and nothing else happens. */
  const run = (action: (actions: Actions) => void) => {
    const isWaiting =
      !isTop &&
      closeOpenItemFor(() => {
        action(latest.current)
      })
    if (!isWaiting) action(actions)
  }
  useEffect(() => {
    if (!isTop || openItem) return
    // The address follows first, so that going back leads here again.
    if (date !== addressDate) show(lastView, date)
    else takeNextAction()?.()
  })

  // The focus goes back to the item, also to a new one, and when it was drawn again meanwhile.
  const wasOpen = useRef(false)
  useEffect(() => {
    const isClosed = wasOpen.current && !openItem
    wasOpen.current = openItem !== null
    if (!isClosed || selectedId === null) return
    const timer = window.setTimeout(() => {
      // Something else can have it by now.
      if (document.activeElement?.matches('body, [data-layer]') !== true) return
      const button = findEntryElements(selectedId)[0]?.closest<HTMLElement>('[role=button]')
      button?.focus({ preventScroll: true })
    })
    return () => {
      window.clearTimeout(timer)
    }
  }, [openItem, selectedId])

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

  /** The last key that came while the address was already another one, but the page not drawn yet */
  const early = useRef<Shortcut>(null)
  const handleShortcut = (shortcut: Shortcut) => {
    if (window.location.pathname !== pathname) {
      // Something else can be selected by then.
      early.current = shortcut.type === 'delete' ? null : shortcut
      return
    }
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
        setSelectedId(null)
    }
  }
  useShortcuts(isTop, handleShortcut)
  useEffect(() => {
    const shortcut = early.current
    if (!shortcut || (isTop && window.location.pathname !== pathname)) return
    early.current = null
    if (isTop) handleShortcut(shortcut)
  })
  useWheelSteps(content, view === 'month' && isTop, actions.step)

  const isDay = view === 'day'
  return (
    <div
      data-layout="mac"
      className="relative flex h-full bg-mac-weekday pr-safe-right pb-safe-bottom pl-safe-left text-[13px]"
    >
      <SidebarButton isOpen={sidebar.isOpen} onToggle={sidebar.toggle} />
      {sidebar.isOpen && <Sidebar date={date} today={today} onSelectDate={selectDate} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="@container relative flex min-h-0 flex-1 flex-col pt-safe-top">
          <Toolbar
            view={view}
            date={date}
            isSidebarOpen={sidebar.isOpen}
            onSelectView={(next) => {
              run((now) => {
                now.show(next, date)
              })
            }}
          />
          <TitleBar view={view} date={date} onStep={step} onToday={goToToday} />
          {isDay && <DayPanel date={date} today={today} onSelectDate={selectDate} />}
          <main
            ref={content}
            className={`flex min-h-0 flex-1 flex-col ${isDay ? '@4xl:mr-[387px]' : ''}`}
          >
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
                <Grid
                  // The current time is drawn anew in another timezone.
                  key={`${view} ${timezone}`}
                  view={view}
                  date={date}
                  today={today}
                  timezone={timezone}
                  selectedId={selectedId}
                  scrollCount={scrollCount}
                  isActive={isTop}
                  onOpen={(entry) => {
                    // A click on the open item changes nothing.
                    if (entry.id === openId) return
                    run((now) => {
                      now.openEntry(entry)
                    })
                  }}
                  onDeselect={() => {
                    setSelectedId(null)
                  }}
                  onCreate={(times) => {
                    run((now) => {
                      now.openOnTop(getTimedItemPath(times))
                    })
                  }}
                />
              )
            )}
          </main>
        </div>
        <div className="relative z-20 bg-mac-weekday">
          {hasFailed && (
            <NoticeLine
              text="The calendar could not be loaded."
              // The service worker of the old version would give a reloaded page the same files again.
              action={update ? 'Update' : canRetry ? 'Retry' : 'Reload'}
              onAction={
                update ??
                (canRetry
                  ? retry
                  : () => {
                      window.location.reload()
                    })
              }
            />
          )}
          <Notices />
        </div>
      </div>
    </div>
  )
}
