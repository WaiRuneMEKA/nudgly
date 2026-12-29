import FullCalendar, {
  joinClassNames,
  type CalendarRef,
  type DateClickInfo,
  type EventApi,
  type EventInput,
} from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/react/daygrid'
import interactionPlugin from '@fullcalendar/react/interaction'
import '@fullcalendar/react/skeleton.css'
import timeGridPlugin from '@fullcalendar/react/timegrid'
import { X } from 'lucide-react'
import {
  memo,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  dragItem,
  getBlock,
  isSameTime,
  type Block,
  type Drag,
} from '../../../../shared/calendarBlocks'
import { getDayHeading } from '../../../../shared/calendarViews'
import {
  formatClock,
  formatDay,
  getColumnTitle,
  getDayNumber,
  getMinutes,
} from '../../../../shared/dateNames'
import {
  addDays,
  getLocalMs,
  toLocalDate,
  type LocalDate,
} from '../../../../shared/localTime'
import { getMonthIndex } from '../../../../shared/monthGrid'
import { getHalfHour, getMarkedTimes, type NewItemTimes } from '../../../../shared/newItemTimes'
import { getFirstOccurrence } from '../../../../shared/recurrence'
import { getOccurrenceItem, type ScheduleColumns } from '../../../../shared/schedule'
import { WEEKDAYS } from '../../../../shared/weekdays'
import { DRAWN_WEEKS, getWeekDate, WEEK_COUNT } from '../../../../shared/weekGrid'
import { useCalendarData, type CalendarData } from '../../../data/calendarData'
import type { Scope } from '../../../data/occurrences'
import { hasOccurrence } from '../../../data/replacedOccurrences'
import type { VisibleItem } from '../../../data/visibleItems'
import { useNow } from '../../../lib/useNow'
// Here, so that they are in the file that only a Mac loads, see useMacFiles.ts.
export { ItemPopover } from '../../items/mac/ItemPopover'
export { MessagePopover } from '../../items/mac/ItemView'
import { EntryContent } from './EntryContent'
import { createGridEvents, getRange, toGridDate, type Entry, type GridView } from './gridEntries'
import {
  closeOpenItem,
  findEntryElements,
  setClickedAt,
  useOpenItem,
  type OpenItem,
} from './openItem'
import { setDragging, useDragCancel, useWhenReleased, whenReleased } from './useDragCancel'
import { useEdgeScroll } from './useEdgeScroll'
import { markRows, useMonthRows } from './useMonthRows'
import { useMonthScroll, type ShownWeeks } from './useMonthScroll'
import { ShownMonth } from './useShownDate'

const VIEW_TYPES: Readonly<Record<GridView, string>> = {
  day: 'timeGridDay',
  week: 'timeGridWeek',
  month: 'dayGrid',
}
const PLUGINS = [dayGridPlugin, timeGridPlugin, interactionPlugin]

const MORNING = 8
/** The current time comes a little above the middle. */
const HOURS_ABOVE = 5

const getEntry = (event: EventApi) => event.extendedProps.entry as Entry

const POPOVER_CLOSE = 'data-close-popover'
/** The list of all items of a busy day */
const closePopover = () => {
  document.querySelector(`[${POPOVER_CLOSE}]`)?.closest('button')?.click()
}

/** The server writes the same time in another way than the app. */
const hasSameSchedule = (a: VisibleItem, b: VisibleItem) =>
  isSameTime(a, b) && a.timezone === b.timezone && a.rrule === b.rrule

interface EventChange {
  event: EventApi
  oldEvent: EventApi
  revert: () => void
}

/** The last drop, while the calendar still has the item from before it */
interface OwnMove {
  from: Entry
  to: ScheduleColumns
  /** Cancels it before the user is asked, because the occurrence was dragged again. */
  takeBack: () => void
}

/** What the calendar shows while something is dragged */
interface HeldEvents {
  events: EventInput[]
  /** The items at the time of the drop, or null before that */
  droppedOn: readonly unknown[] | null
}

export interface EventGridProps {
  view: GridView
  date: LocalDate
  /** Rises whenever a month should go to its first week */
  request: number
  today: LocalDate
  timezone: string
  /** Of the selected occurrence, see DayEntry */
  selectedId: string | null
  /** Rises whenever the calendar should show the current time */
  scrollCount: number
  /** False while something is open on top */
  isActive: boolean
  onOpen: (entry: Entry) => void
  onDeselect: () => void
  onCreate: (times: NewItemTimes) => void
  /** Asks which occurrences of a series were dragged. */
  onAskScope: (item: VisibleItem) => Promise<Scope | null>
  /** What a month shows, whenever that changes */
  onShowWeeks: (weeks: ShownWeeks) => void
}

/** The number of a day in a month. The month takes its color along while it scrolls. */
function DayNumber({ day, isWeekend }: { day: LocalDate; isWeekend: boolean }) {
  const isOutside = getMonthIndex(day) !== use(ShownMonth)
  let color = isWeekend ? 'text-label-2' : ''
  if (isOutside) color = 'text-label-3'
  const number = getDayNumber(day)
  return (
    <span data-outside={isOutside || undefined} className={`mr-2.5 text-[16px] ${color}`}>
      {number === 1 ? formatDay(day) : number}
    </span>
  )
}

/** The lines of all weeks, below those that are drawn. A quick swipe can be ahead of them. */
function EmptyWeeks({ rowHeight }: { rowHeight: number }) {
  return (
    <div aria-hidden className="absolute inset-0 grid grid-cols-7">
      {WEEKDAYS.map(({ name, isWeekend }, index) => (
        <div
          key={name}
          className={`${index > 0 ? 'border-l' : ''} border-mac-line ${isWeekend ? 'bg-mac-weekend' : ''}`}
        />
      ))}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `repeating-linear-gradient(transparent 0 ${rowHeight - 1}px, var(--mac-line) ${rowHeight - 1}px ${rowHeight}px)`,
        }}
      />
    </div>
  )
}

interface GridProps extends EventGridProps {
  items: readonly VisibleItem[]
  openItem: OpenItem | null
  /** As it is now, also while the button is down */
  getItem: (id: string) => VisibleItem | undefined
  moveItem: CalendarData['moveItem']
  moveOccurrence: CalendarData['moveOccurrence']
}

/** Month, week and day. This file and all that it needs is only loaded on a Mac. */
export const EventGrid = memo(function EventGrid(props: EventGridProps) {
  const { items, moveItem, moveOccurrence } = useCalendarData()
  const openItem = useOpenItem()
  const latest = useRef({ items, moveItem, moveOccurrence })
  useLayoutEffect(() => {
    latest.current = { items, moveItem, moveOccurrence }
  })
  const getItem = useCallback(
    (id: string) => latest.current.items.find((item) => item.id === id),
    [],
  )
  const move = useCallback<CalendarData['moveItem']>(
    (item, schedule) => latest.current.moveItem(item, schedule),
    [],
  )
  const moveOne = useCallback<CalendarData['moveOccurrence']>(
    (...move) => latest.current.moveOccurrence(...move),
    [],
  )
  // New items would take the one away that is held.
  const shown = useWhenReleased(useMemo(() => ({ items, openItem }), [items, openItem]))
  return (
    <Grid {...props} {...shown} getItem={getItem} moveItem={move} moveOccurrence={moveOne} />
  )
})

const Grid = memo(function Grid({
  view,
  date,
  request,
  today,
  timezone,
  selectedId,
  scrollCount,
  isActive,
  onOpen,
  onDeselect,
  onCreate,
  onAskScope,
  onShowWeeks,
  items,
  openItem,
  getItem,
  moveItem,
  moveOccurrence,
}: GridProps) {
  const calendar = useRef<CalendarRef>(null)
  const root = useRef<HTMLDivElement>(null)
  const lastClick = useRef<DateClickInfo | null>(null)
  const hasPressedEntry = useRef(false)
  useDragCancel(root)

  const nowMinutes = getMinutes(getLocalMs(useNow(), timezone))
  // New data waits while something is dragged. FullCalendar would keep the old item beside the new one.
  const [held, setHeld] = useState<HeldEvents | null>(null)
  if (held?.droppedOn != null && held.droppedOn !== items) setHeld(null)

  const scroller = useRef<HTMLDivElement>(null)
  const isMonth = view === 'month'
  const { first, rowHeight, tell } = useMonthScroll(scroller, {
    isEnabled: isMonth,
    date,
    request,
    isFrozen: held !== null,
    onShow: (weeks) => {
      onShowWeeks(weeks)
      if (weeks.isSettled && scroller.current) markRows(scroller.current)
    },
  })
  useMonthRows(scroller, first, rowHeight, isMonth)
  useEdgeScroll(scroller, first, rowHeight, isMonth && held?.droppedOn === null)
  // A month draws the same weeks for each of its days. New days would make all items again.
  const shownDate = isMonth ? null : date
  const days = useMemo(() => {
    if (view !== 'month' && shownDate !== null) return getRange(view, shownDate)
    return { from: getWeekDate(first), to: addDays(getWeekDate(first + DRAWN_WEEKS), -1) }
  }, [view, shownDate, first])
  const { from, to } = days
  const visibleRange = useMemo(() => ({ start: days.from, end: addDays(days.to, 1) }), [days])
  const hasToday = from <= today && today <= to
  const getNow = () => getLocalMs(new Date(), timezone)
  const getScrollTime = () => {
    const hour = date === today ? Math.floor(getMinutes(getNow()) / 60) - HOURS_ABOVE : MORNING
    return `${String(Math.max(hour, 0)).padStart(2, '0')}:00:00`
  }
  const [firstScrollTime] = useState(getScrollTime)

  const [moveCount, setMoveCount] = useState(0)
  // FullCalendar keeps a dropped item where it is until it gets a new list. So each answer to a move
  // makes one, also when it leaves the items as they were.
  const item = openItem?.item
  const isChanged = openItem?.isChanged === true
  /** The series with a drop that has no answer yet. Their other occurrences can change with it. */
  const [moving, setMoving] = useState<readonly string[]>([])
  const replacement =
    item && (isChanged || !items.some(({ id }) => id === item.id)) ? openItem : null
  const { events: latestEvents } = useMemo(
    () => ({
      moveCount,
      events: createGridEvents(
        items,
        isMonth ? 'month' : 'timeline',
        days,
        timezone,
        replacement,
        ({ id }) =>
          !isChanged && !moving.includes(id) && (id !== replacement?.item?.id || replacement.aloneKey === null),
      ),
    }),
    [moveCount, items, isMonth, days, timezone, replacement, isChanged, moving],
  )
  // A quick drop comes before the calendar has the handlers of the next render.
  const latestItems = useRef(items)
  useLayoutEffect(() => {
    latestItems.current = items
  })
  const draggedEvents = useRef(latestEvents)
  const ownMove = useRef<OwnMove | null>(null)
  const startDrag = () => {
    setDragging(true)
    // With a new list, the last drop is in the items.
    if (!held) ownMove.current = null
    draggedEvents.current = held?.events ?? latestEvents
    setHeld({ events: draggedEvents.current, droppedOn: null })
    // It has no changes, because nothing could be dragged then.
    closeOpenItem()
  }
  const releaseEvents = () => {
    // After the drop, which comes right after the end of the drag.
    window.setTimeout(() => {
      setHeld((now) => (now?.droppedOn == null ? null : now))
      setDragging(false)
    })
  }
  // Another view has another FullCalendar, which knows nothing about a drag.
  useEffect(
    () => () => {
      setDragging(false)
    },
    [view],
  )

  useLayoutEffect(() => {
    if (!isMonth) calendar.current?.getApi().gotoDate(date)
  }, [date, isMonth])
  const scroll = useRef<() => void>(undefined)
  useEffect(() => {
    scroll.current = () => calendar.current?.getApi().scrollToTime(getScrollTime())
  })
  useEffect(() => {
    if (scrollCount > 0) scroll.current?.()
  }, [scrollCount])
  // The new item takes the place of the marked time.
  useEffect(() => {
    calendar.current?.getApi().unselect()
  }, [isActive])
  // An hour that cannot be seen comes into view, when the item opens and when its time changes.
  const entryId = openItem?.entryId ?? null
  const latestStart = useRef<number | null>(null)
  useEffect(() => {
    latestStart.current =
      item?.start_at == null ? null : getMinutes(getLocalMs(new Date(item.start_at), timezone))
  })
  const block = item ? `${item.start_at} ${item.all_day}` : null
  useEffect(() => {
    if (entryId === null || block === null || isMonth) return
    // FullCalendar draws a moment later.
    const timer = window.setTimeout(() => {
      const element = findEntryElements(entryId).find((e) => root.current?.contains(e))
      const start = latestStart.current
      if (!element || start === null) return
      let frame = element.parentElement
      while (frame && !/auto|scroll/.test(getComputedStyle(frame).overflowY)) {
        frame = frame.parentElement
      }
      if (!frame) return
      const [box, visible] = [element.getBoundingClientRect(), frame.getBoundingClientRect()]
      if (box.top >= visible.top && box.top + 20 <= visible.bottom) return
      const hour = Math.max(0, Math.floor(start / 60) - HOURS_ABOVE)
      calendar.current?.getApi().scrollToTime(`${String(hour).padStart(2, '0')}:00:00`)
    }, 50)
    return () => {
      window.clearTimeout(timer)
    }
  }, [entryId, block, date, isMonth])

  const handleDrag = ({ event, oldEvent, revert }: EventChange, edge: Drag['edge']) => {
    const entry = getEntry(oldEvent)
    const { item: shownItem, occurrence } = entry
    const isSeries = shownItem.rrule !== null
    // Dropped a moment ago, and dragged again before the calendar has got its new list
    const own = ownMove.current?.from === entry ? ownMove.current : null
    // The answer to its last move can have come while it was held. Another change from elsewhere is not
    // what the user saw, and saving tells about it.
    const latestItem = getItem(shownItem.id)
    const isKnown =
      latestItem &&
      (isSeries
        ? hasSameSchedule(latestItem, shownItem) && hasOccurrence(latestItem, occurrence.key)
        : hasSameSchedule(latestItem, { ...shownItem, ...own?.to }))
    const item = isKnown ? latestItem : shownItem
    const single = isSeries ? { ...getOccurrenceItem(item, occurrence), rrule: null } : item
    const placed = own ? { ...single, ...own.to } : single
    const time = own && getFirstOccurrence(placed, [])?.time
    const before = time
      ? getBlock(time, isMonth ? 'month' : 'timeline', timezone)
      : (oldEvent.extendedProps.block as Block)
    const { start, end, allDay } = event
    const after = start && { start: start.getTime(), end: end?.getTime() ?? null, allDay }
    const schedule = after && dragItem(placed, { before, after, edge }, new Date(), timezone)
    if (!schedule) {
      revert()
      return
    }
    own?.takeBack()
    let isTakenBack = false
    let takeBack: () => void = () => undefined
    const askScope = () =>
      new Promise<Scope | null>((resolve) => {
        takeBack = () => {
          isTakenBack = true
          resolve(null)
        }
        // A question would take the button away from another drag that has started already.
        whenReleased(() => {
          if (!isTakenBack) void onAskScope(item).then(resolve)
        })
      })
    // The items know about the move a moment later. Until then, the old list would show the item at its old
    // place again.
    const dropped = { events: draggedEvents.current, droppedOn: latestItems.current }
    setHeld(dropped)
    let moved: Promise<void>
    if (!isSeries) moved = moveItem(item, schedule)
    // It is back where it came from.
    else if (isSameTime(schedule, single)) moved = Promise.resolve()
    else {
      setMoving((ids) => [...ids, item.id])
      moved = moveOccurrence(item, occurrence.key, schedule, askScope).then(() => {
        whenReleased(() => {
          setMoving((ids) => ids.toSpliced(ids.indexOf(item.id), 1))
        })
      })
    }
    ownMove.current = {
      from: entry,
      to: schedule,
      takeBack: () => {
        takeBack()
      },
    }
    void moved.then(() => {
      whenReleased(() => {
        setHeld((now) => (now === dropped ? null : now))
        setMoveCount((count) => count + 1)
      })
    })
  }

  const createAtClick = () => {
    const click = lastClick.current
    if (!click) return
    const local = click.date.getTime()
    const day = { date: toLocalDate(local), time: null, end: null }
    if (view === 'month') onCreate({ ...day, allDay: false })
    else onCreate(click.allDay ? { ...day, allDay: true } : getHalfHour(local))
  }

  const isSelected = ({ event }: { event: EventApi }) => event.id !== '' && event.id === selectedId

  const grid = (
    <FullCalendar
      key={view}
      ref={calendar}
      plugins={PLUGINS}
      initialView={VIEW_TYPES[view]}
      initialDate={date}
      timeZone="UTC"
      now={() => toGridDate(getNow())}
      height="100%"
      headerToolbar={false}
      events={held?.events ?? latestEvents}
      eventOrder="order"
      // A month
      visibleRange={isMonth ? visibleRange : undefined}
      fixedWeekCount={false}
      dayMaxEvents
      // The rows share the height, so they need none of their own.
      aspectRatio={1000}
      dayHeaders={view === 'week'}
      // The hours
      slotDuration="01:00:00"
      snapDuration="00:15:00"
      slotMinHeight={60}
      scrollTime={firstScrollTime}
      scrollTimeReset={false}
      slotEventOverlap={false}
      eventMinHeight={18}
      eventShortHeight={36}
      nowIndicator
      allDayText="all-day"
      // What the mouse does
      editable
      eventResizableFromStart
      dragRevertDuration={0}
      selectable={!isMonth}
      selectMirror
      // An item that cannot be dragged is no empty place either.
      selectAllow={() => !hasPressedEntry.current}
      selectMinDistance={5}
      unselectAuto={false}
      eventClick={({ event, jsEvent }) => {
        // The circle of a task is inside of its item.
        if (jsEvent.target instanceof Element && jsEvent.target.closest('[role=checkbox]')) return
        closePopover()
        // Where the item is seen, and not where the scrolling started
        if (isMonth) tell(true)
        setClickedAt(jsEvent.detail > 0 ? { x: jsEvent.clientX, y: jsEvent.clientY } : null)
        onOpen(getEntry(event))
      }}
      dateClick={(info) => {
        lastClick.current = info
        onDeselect()
      }}
      select={({ start, end, allDay }) => {
        onCreate(getMarkedTimes(start.getTime(), end.getTime(), allDay))
      }}
      eventDragStart={startDrag}
      eventDragStop={releaseEvents}
      eventResizeStart={startDrag}
      eventResizeStop={releaseEvents}
      eventDrop={(info) => {
        handleDrag(info, null)
      }}
      eventResize={(info) => {
        handleDrag(info, info.startDelta.milliseconds || info.startDelta.days ? 'start' : 'end')
      }}
      // When something else is drawn between the last movement and the drop, FullCalendar takes itself for
      // another calendar and does not tell about the drop. A new list puts the item back.
      eventLeave={() => {
        setMoveCount((count) => count + 1)
      }}
      // Items
      eventContent={(info) => <EntryContent info={info} isSelected={isSelected(info)} />}
      eventClass="cursor-default text-[12px] leading-4"
      rowEventClass={({ isStart, isEnd }) =>
        joinClassNames(
          isMonth ? 'mb-px h-4' : 'mb-0.5 h-5',
          isStart && 'ml-0.5',
          isEnd && 'mr-0.5',
        )
      }
      eventInnerClass="min-w-0"
      rowEventBeforeClass={({ isStartResizable }) =>
        isStartResizable && 'absolute inset-y-0 left-0 w-1.5'
      }
      rowEventAfterClass={({ isEndResizable }) =>
        isEndResizable && 'absolute inset-y-0 right-0 w-1.5'
      }
      listItemEventClass={joinClassNames('mx-0.5', isMonth ? 'mb-px h-4' : 'mb-0.5 h-5')}
      columnEventClass="mr-px mb-px"
      columnEventBeforeClass={({ isStartResizable }) =>
        isStartResizable && 'absolute inset-x-0 top-0 h-1.5'
      }
      columnEventAfterClass={({ isEndResizable }) =>
        isEndResizable && 'absolute inset-x-0 bottom-0 h-1.5'
      }
      highlightClass="bg-control"
      rowMoreLinkClass={joinClassNames(
        'mx-0.5 px-1 text-[11px] font-medium text-label-2',
        isMonth ? 'h-4 leading-4' : 'h-5 leading-5',
      )}
      moreLinkContent={({ num }) => `${num} more…`}
      moreLinkHint={(num: number) => `Show ${num} more`}
      // Days
      dayHeaderClass={({ inPopover }) => (inPopover ? '' : 'justify-center')}
      dayHeaderAlign={({ inPopover }) => (inPopover ? 'start' : 'center')}
      dayHeaderInnerClass={({ inPopover, dow }) =>
        inPopover
          ? 'pt-2.5 pr-10 pb-1.5 pl-3 font-semibold'
          : joinClassNames(
              'flex h-[38px] items-center gap-1 pt-2 text-[16px]',
              (dow === 0 || dow === 6) && 'text-label-2',
            )
      }
      dayHeaderContent={({ date: marker, inPopover, isToday }) => {
        const day = toLocalDate(marker.getTime())
        if (inPopover) return getDayHeading(day)
        const title = getColumnTitle(day)
        return (
          <>
            {title.weekday}{' '}
            <span
              className={
                isToday
                  ? 'flex size-6.5 items-center justify-center rounded-full bg-accent text-on-accent'
                  : ''
              }
            >
              {title.day}
            </span>
          </>
        )
      }}
      dayHeaderDividerClass="border-b border-mac-line-strong"
      dayRowClass={isMonth ? 'border border-mac-line' : ''}
      dayCellClass={({ dow, inPopover }) =>
        inPopover
          ? ''
          : joinClassNames('border border-mac-line', (dow === 0 || dow === 6) && 'bg-mac-weekend')
      }
      dayCellInnerClass={({ inPopover }) =>
        inPopover ? 'max-h-80 overflow-y-auto px-1.5 pb-2.5' : ''
      }
      dayCellTopInnerClass="flex h-[31px] items-center justify-end"
      dayCellTopContent={({ date: marker, isToday, dow }) => {
        const day = toLocalDate(marker.getTime())
        return isToday ? (
          <span className="mr-[3px] flex size-6.5 items-center justify-center rounded-full bg-accent text-[16px] text-on-accent">
            {getDayNumber(day)}
          </span>
        ) : (
          <DayNumber day={day} isWeekend={dow === 0 || dow === 6} />
        )
      }}
      popoverClass="z-20 w-60 rounded-[10px] border border-mac-line-strong bg-mac-panel text-[13px]"
      popoverCloseClass="absolute top-2 right-2 flex size-6 items-center justify-center rounded-md text-label-2"
      popoverCloseContent={() => (
        <X {...{ [POPOVER_CLOSE]: '' }} aria-hidden size={14} strokeWidth={2} />
      )}
      // The timeline
      views={{
        timeGrid: {
          dayCellTopClass: 'h-px',
          dayCellBottomClass: 'min-h-0.5',
        },
      }}
      allDayHeaderClass="justify-end items-start"
      allDayHeaderInnerClass="w-15 pt-[3px] pr-[5px] pb-1 text-right text-[11px]/4 text-label-2"
      allDayDividerClass="border-b-2 border-mac-line-strong"
      slotHeaderClass="justify-end"
      slotHeaderInnerClass={({ isFirst }) =>
        joinClassNames(
          'relative -top-2 w-15 pr-[5px] text-right text-[11px]/4 font-medium text-label-2 tabular-nums',
          isFirst && 'invisible',
        )
      }
      slotHeaderContent={({ date: marker }) => {
        const minutes = getMinutes(marker.getTime())
        // The current time covers the label of a near hour.
        const isCovered = hasToday && Math.abs(minutes - nowMinutes) < 14
        return <span className={isCovered ? 'invisible' : ''}>{formatClock(minutes)}</span>
      }}
      slotLaneClass="border border-mac-line"
      dayLaneClass={({ dow }) =>
        joinClassNames(
          'border border-mac-line',
          // Below the lines of the hours, which are in another layer
          (dow === 0 || dow === 6) && 'bg-mac-weekend-tint',
        )
      }
      nowIndicatorLineClass="-mt-px border-t-2 border-accent"
      nowIndicatorDotClass="-mt-1 -ml-1 size-2 rounded-full bg-accent"
      nowIndicatorHeaderClass="flex h-4.25 w-10.5 -translate-y-1/2 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-on-accent tabular-nums ml-3 after:absolute after:left-12 after:w-[100vw] after:border-t after:border-accent after:opacity-25"
      nowIndicatorHeaderContent={({ date: marker }) => formatClock(getMinutes(marker.getTime()))}
    />
  )

  return (
    <div
      ref={root}
      className="min-h-0 flex-1 select-none"
      onMouseDownCapture={(event) => {
        const { target } = event
        hasPressedEntry.current = target instanceof Element && target.closest('[role=button]') !== null
      }}
      onDoubleClick={({ target }) => {
        const isEmptyPlace =
          target instanceof Element &&
          root.current?.contains(target) === true &&
          !target.closest('[role=button], button, [data-entry]')
        // FullCalendar tells about the clicks a moment after them.
        if (isEmptyPlace) window.setTimeout(createAtClick)
      }}
    >
      {isMonth ? (
        <div
          ref={scroller}
          data-scroller
          onScroll={() => {
            // Its day moves away. An item that is dragged out of it still needs it.
            if (held === null) closePopover()
          }}
          className={`no-scrollbar relative h-full overscroll-contain [overflow-anchor:none] ${isActive ? 'overflow-y-auto' : 'overflow-y-hidden'}`}
        >
          <div className="relative" style={{ height: WEEK_COUNT * rowHeight }}>
            <EmptyWeeks rowHeight={rowHeight} />
            {rowHeight > 0 && (
              <div
                // In a layer of its own. Safari takes much longer to draw a number again in one of all years.
                className="absolute inset-x-0 bg-mac-weekday will-change-transform"
                style={{ top: first * rowHeight, height: DRAWN_WEEKS * rowHeight }}
              >
                {grid}
              </div>
            )}
          </div>
        </div>
      ) : (
        grid
      )}
    </div>
  )
})
