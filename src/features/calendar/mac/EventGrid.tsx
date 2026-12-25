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
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { dragItem, type Block, type Drag } from '../../../../shared/calendarBlocks'
import { getDayHeading } from '../../../../shared/calendarViews'
import {
  formatClock,
  formatDay,
  getColumnTitle,
  getDayNumber,
  getMinutes,
} from '../../../../shared/dateNames'
import { getLocalMs, toLocalDate, type LocalDate } from '../../../../shared/localTime'
import { getHalfHour, getMarkedTimes, type NewItemTimes } from '../../../../shared/newItemTimes'
import { useCalendarData } from '../../../data/calendarData'
import { useNow } from '../../../lib/useNow'
// Here, so that they are in the file that only a Mac loads, see useMacFiles.ts.
export { ItemPopover } from '../../items/mac/ItemPopover'
export { MessagePopover } from '../../items/mac/ItemView'
export { SeriesPopover } from '../../items/mac/SeriesPopover'
import { EntryContent } from './EntryContent'
import { createGridEvents, getRange, toGridDate, type Entry, type GridView } from './gridEntries'
import { closeOpenItem, findEntryElements, setClickedAt, useOpenItem } from './openItem'
import { useDragCancel } from './useDragCancel'

const VIEW_TYPES: Readonly<Record<GridView, string>> = {
  day: 'timeGridDay',
  week: 'timeGridWeek',
  month: 'dayGridMonth',
}
const PLUGINS = [dayGridPlugin, timeGridPlugin, interactionPlugin]

const MORNING = 8
/** The current time comes a little above the middle. */
const HOURS_ABOVE = 5

const getEntry = (event: EventApi) => event.extendedProps.entry as Entry

const POPOVER_CLOSE = 'data-close-popover'

/** What the calendar shows while something is dragged */
interface HeldEvents {
  events: EventInput[]
  /** The items at the time of the drop, or null before that */
  droppedOn: readonly unknown[] | null
}

export interface EventGridProps {
  view: GridView
  date: LocalDate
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
}

/** Month, week and day. This file and all that it needs is only loaded on a Mac. */
export function EventGrid({
  view,
  date,
  today,
  timezone,
  selectedId,
  scrollCount,
  isActive,
  onOpen,
  onDeselect,
  onCreate,
}: EventGridProps) {
  const { items, moveItem } = useCalendarData()
  const openItem = useOpenItem()
  const calendar = useRef<CalendarRef>(null)
  const root = useRef<HTMLDivElement>(null)
  const lastClick = useRef<DateClickInfo | null>(null)
  const hasPressedEntry = useRef(false)
  useDragCancel(root)

  const nowMinutes = getMinutes(getLocalMs(useNow(), timezone))
  const { from, to } = getRange(view, date)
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
  const canDrag = openItem?.isChanged !== true
  const replacement =
    item && (openItem.isChanged || !items.some(({ id }) => id === item.id)) ? item : null
  const { events: latestEvents } = useMemo(
    () => ({
      moveCount,
      events: createGridEvents(items, view, date, timezone, replacement, canDrag),
    }),
    [moveCount, items, view, date, timezone, replacement, canDrag],
  )
  // New data waits while something is dragged. FullCalendar would keep the old item beside the new one.
  const [held, setHeld] = useState<HeldEvents | null>(null)
  if (held?.droppedOn != null && held.droppedOn !== items) setHeld(null)
  // A quick drop comes before the calendar has the handlers of the next render.
  const latestItems = useRef(items)
  useLayoutEffect(() => {
    latestItems.current = items
  })
  const draggedEvents = useRef(latestEvents)
  const startDrag = () => {
    draggedEvents.current = latestEvents
    setHeld({ events: latestEvents, droppedOn: null })
    // It has no changes, because nothing could be dragged then.
    closeOpenItem()
  }
  const releaseEvents = () => {
    // After the drop, which comes right after the end of the drag.
    window.setTimeout(() => {
      setHeld((now) => (now?.droppedOn == null ? null : now))
    })
  }

  useLayoutEffect(() => {
    calendar.current?.getApi().gotoDate(date)
  }, [date])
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
  const isInTimeline = view !== 'month'
  useEffect(() => {
    if (entryId === null || block === null || !isInTimeline) return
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
  }, [entryId, block, date, isInTimeline])

  const handleDrag = (
    { event, oldEvent, revert }: { event: EventApi; oldEvent: EventApi; revert: () => void },
    edge: Drag['edge'],
  ) => {
    const { item } = getEntry(oldEvent)
    const { start, end, allDay } = event
    const after = start && { start: start.getTime(), end: end?.getTime() ?? null, allDay }
    const before = oldEvent.extendedProps.block as Block
    const schedule = after && dragItem(item, { before, after, edge }, new Date(), timezone)
    if (!schedule) {
      revert()
      return
    }
    // The items know about the move a moment later. Until then, the old list would show the item at its old
    // place again.
    const dropped = { events: draggedEvents.current, droppedOn: latestItems.current }
    setHeld(dropped)
    void moveItem(item, schedule).then(() => {
      setHeld((now) => (now === dropped ? null : now))
      setMoveCount((count) => count + 1)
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

  return (
    <div
      ref={root}
      className="min-h-0 flex-1 select-none"
      onPointerDownCapture={({ target }) => {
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
        dayMaxEvents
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
        selectable={view !== 'month'}
        selectMirror
        // An item that cannot be dragged is no empty place either.
        selectAllow={() => !hasPressedEntry.current}
        selectMinDistance={5}
        unselectAuto={false}
        eventClick={({ event, jsEvent }) => {
          // The circle of a task is inside of its item.
          if (jsEvent.target instanceof Element && jsEvent.target.closest('[role=checkbox]')) return
          document.querySelector(`[${POPOVER_CLOSE}]`)?.closest('button')?.click()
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
        // Items
        eventContent={(info) => <EntryContent info={info} isSelected={isSelected(info)} />}
        eventClass="cursor-default text-[12px] leading-4"
        rowEventClass={({ isStart, isEnd }) =>
          joinClassNames(
            view === 'month' ? 'mb-px h-4' : 'mb-0.5 h-5',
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
        listItemEventClass={joinClassNames('mx-0.5', view === 'month' ? 'mb-px h-4' : 'mb-0.5 h-5')}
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
          view === 'month' ? 'h-4 leading-4' : 'h-5 leading-5',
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
        dayRowClass={view === 'month' ? 'border border-mac-line' : ''}
        dayCellClass={({ dow, inPopover }) =>
          inPopover
            ? ''
            : joinClassNames('border border-mac-line', (dow === 0 || dow === 6) && 'bg-mac-weekend')
        }
        dayCellInnerClass={({ inPopover }) =>
          inPopover ? 'max-h-80 overflow-y-auto px-1.5 pb-2.5' : ''
        }
        dayCellTopInnerClass="flex h-[31px] items-center justify-end"
        dayCellTopContent={({ date: marker, isToday, isOther, dow }) => {
          const day = toLocalDate(marker.getTime())
          const number = getDayNumber(day)
          let color = dow === 0 || dow === 6 ? 'text-label-2' : ''
          if (isOther) color = 'text-label-3'
          return isToday ? (
            <span className="mr-[3px] flex size-6.5 items-center justify-center rounded-full bg-accent text-[16px] text-on-accent">
              {number}
            </span>
          ) : (
            <span className={`mr-2.5 text-[16px] ${color}`}>
              {number === 1 ? formatDay(day) : number}
            </span>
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
    </div>
  )
}
