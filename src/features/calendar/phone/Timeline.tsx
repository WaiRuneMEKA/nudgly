import { memo, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { getDayEntries, type DayEntry } from '../../../../shared/calendarDays'
import { formatFullDate, formatMinutes, getMinutes } from '../../../../shared/dateNames'
import { addDays, countDays, getLocalMs, type LocalDate } from '../../../../shared/localTime'
import { FIRST_DATE, LAST_DATE } from '../../../../shared/monthGrid'
import { layoutTimeline } from '../../../../shared/timelineLayout'
import { useCalendarData } from '../../../data/calendarData'
import type { VisibleItem } from '../../../data/visibleItems'
import { prefersReducedMotion } from '../../../lib/motion'
import { useNow } from '../../../lib/useNow'
import { useScrollIndex } from '../../../lib/useScrollIndex'
import { useWindowWidth } from '../../../lib/useWindowSize'
import { AllDayPill, TimelineBlock } from './TimelineBlock'
import { useWindow } from './useWindow'

const HOURS = Array.from({ length: 25 }, (_, hour) => hour)
const DAY_LIMITS = { first: 0, last: countDays(FIRST_DATE, LAST_DATE) }
const DAY_RADIUS = 1000
/** Above 0:00, for its label, and below the end of the day, for a task that is due just before it. */
const EDGE = 12
const END_EDGE = 28
/** Columns that get their snap points together */
const SNAP_BLOCK = 50
const PILL_GAP = 3
const MIN_BLOCK_HEIGHT = 24
/** The badge with the time hides the label of an hour that is closer than this. */
const BADGE_HEIGHT = 14
const MAX_PILLS = 3
const DEFAULT_MINUTES = 8 * 60

export interface TimelineStyle {
  /** Numbers are CSS pixels, measured on iOS 18. */
  hourHeight: number
  titleHeight: number
  pillHeight: number
  /** Between a column and its items */
  insetLeft: number
  insetRight: number
  /** The column with the hours, next to the safe area */
  gutterWidth: number
  hasColumnLines: boolean
  /** Also in front of the first column */
  hasGutterLine: boolean
  /** Of the titles of items */
  fontSize: number
}

interface Props {
  /** The day in the first column. */
  first: LocalDate
  today: LocalDate
  timezone: string
  columnWidth: number
  style: TimelineStyle
  /** Another number scrolls to the first day and the current time again. */
  nowRequest: number
  corner?: (first: LocalDate) => ReactNode
  renderTitle: (date: LocalDate) => ReactNode
  /** Returns whether that changed the address. */
  onFirstChange: (first: LocalDate) => boolean
  /** Space for a bar that covers the bottom. */
  className?: string
}

const getDate = (index: number) => addDays(FIRST_DATE, index)

/**
 * Days next to each other with 24 hours below each other. One scroller moves both ways, so that the
 * hours and the titles always stay in line. A sideways swipe stops at a day.
 */
export function Timeline(props: Props) {
  const { first, today, timezone, columnWidth, style, nowRequest, onFirstChange } = props
  const { hourHeight, pillHeight, gutterWidth } = style
  const gutter = `calc(var(--safe-left) + ${gutterWidth}px)`
  const { key } = useLocation()
  const { items, isReady } = useCalendarData()
  const now = useNow()
  const nowMinutes = getMinutes(getLocalMs(now, timezone))
  const scroller = useRef<HTMLDivElement>(null)

  const target = countDays(FIRST_DATE, first)
  const days = useWindow(target, DAY_RADIUS, DAY_LIMITS)
  const getPosition = (index: number) => (index - days.first) * columnWidth

  // One pixel more covers the line in front of the first column.
  const gutterCover = style.hasGutterLine ? gutter : `calc(${gutter} + 1px)`

  // The last one can be cut off.
  const columnCount = Math.ceil((useWindowWidth() - gutterWidth) / columnWidth)
  const place = useRef({ top: -1, isReady: false, request: -1 })
  const getTop = (minutes: number) => EDGE + (minutes / 60) * hourHeight

  const isToday = (index: number) => getDate(index) === today

  // Goes to the current time, or to the first item of another day. Once more when the items arrive,
  // unless the user has scrolled by then. It runs before the sideways scrolling below.
  useLayoutEffect(() => {
    const element = scroller.current
    const { current } = place
    if (!element || (current.isReady && current.request === nowRequest)) return
    const isAsked = current.request !== nowRequest
    if (!isAsked && (!isReady || element.scrollTop !== current.top)) return

    const visible = Math.max(1, Math.floor((element.clientWidth - gutterWidth) / columnWidth))
    const last = target + visible - 1
    const showsToday = today >= getDate(target) && today <= getDate(last)
    let minutes = nowMinutes - (0.3 * element.clientHeight * 60) / hourHeight
    if (!showsToday && !(isAsked && current.request !== -1)) {
      const entries = getDayEntries(items, {
        from: getDate(target),
        to: getDate(last),
        timezone,
      })
      const starts = [...entries.values()]
        .flat()
        .flatMap((entry) => (entry.isAllDay ? [] : entry.start))
      minutes = (starts.length > 0 ? Math.min(...starts) : DEFAULT_MINUTES) - 60
    }
    // On the same day, the way there shows.
    const isSmooth =
      isAsked &&
      current.request !== -1 &&
      Math.abs(element.scrollLeft - getPosition(target)) < 1 &&
      !prefersReducedMotion()
    const limit = element.scrollHeight - element.clientHeight
    const top = Math.min(limit, Math.max(0, getTop(minutes)))
    element.scrollTo({ top, behavior: isSmooth ? 'smooth' : 'instant' })
    place.current = { top: isSmooth ? top : element.scrollTop, isReady, request: nowRequest }
  })

  const index = useScrollIndex({
    scroller,
    axis: 'x',
    getIndex: (position) =>
      Math.min(days.last, Math.max(days.first, days.first + Math.round(position / columnWidth))),
    getPosition,
    target,
    // Also when Today does not change the address.
    request: `${key} ${nowRequest}`,
    layout: `${columnWidth} ${days.first}`,
    onSettle: (day) => day !== target && onFirstChange(getDate(day)),
  })

  const shown: number[] = []
  for (const start of index === target ? [index] : [index, target]) {
    for (let day = start - 1; day <= start + columnCount; day++) {
      if (day >= days.first && day <= days.last && !shown.includes(day)) shown.push(day)
    }
  }
  shown.sort((a, b) => a - b)
  const isVisible = (day: number) => day >= index && day < index + columnCount

  const from = getDate(shown[0] ?? index)
  const to = getDate(shown.at(-1) ?? index)
  const entries = useMemo(
    () => getDayEntries(items, { from, to, timezone }),
    [items, from, to, timezone],
  )
  const getEntries = (day: number) => entries.get(getDate(day)) ?? []
  const pillCount = Math.max(
    0,
    ...shown
      .filter(isVisible)
      .map((day) => getEntries(day).filter(({ isAllDay }) => isAllDay).length),
  )
  // A part of the next one shows that there are more.
  const shownPills = Math.min(pillCount, MAX_PILLS + 0.5)
  const allDayHeight = pillCount === 0 ? 0 : shownPills * (pillHeight + PILL_GAP) + 2
  const showsNow = shown.some((day) => isVisible(day) && isToday(day))

  return (
    <main
      ref={scroller}
      data-part="day"
      tabIndex={0}
      aria-label="Timeline"
      className={`no-scrollbar relative min-h-0 flex-1 snap-x snap-mandatory overflow-auto overscroll-contain [--separator:var(--grid-line)] [overflow-anchor:none] ${props.className ?? ''}`}
      style={{ scrollPaddingLeft: gutter }}
    >
      <div
        className="relative"
        style={{
          width: `calc(${gutter} + ${(days.last - days.first + 1) * columnWidth}px)`,
        }}
      >
        <div
          className="hairline-b sticky top-0 z-20 bg-bg"
          style={{ height: style.titleHeight + allDayHeight }}
        >
          {shown.map((day) => (
            <div
              key={day}
              inert={!isVisible(day)}
              className={`absolute inset-y-0 ${style.hasColumnLines ? 'hairline-l' : ''}`}
              style={{
                left: `calc(${gutter} + ${getPosition(day)}px)`,
                width: columnWidth,
              }}
            >
              <div style={{ height: style.titleHeight }}>{props.renderTitle(getDate(day))}</div>
              <ul
                className="no-scrollbar flex flex-col overflow-y-auto"
                style={{
                  height: allDayHeight,
                  gap: PILL_GAP,
                  paddingTop: 1.5,
                  paddingLeft: style.insetLeft,
                  paddingRight: style.insetRight - 1,
                }}
              >
                {getEntries(day)
                  .filter(({ isAllDay }) => isAllDay)
                  .map((entry) => (
                    <AllDayPill
                      key={entry.id}
                      entry={entry}
                      height={pillHeight}
                      fontSize={style.fontSize}
                    />
                  ))}
              </ul>
            </div>
          ))}
          <div
            className="sticky left-0 h-full bg-bg text-right text-[11px] text-label-2"
            style={{ width: gutterCover }}
          >
            <div style={{ height: style.titleHeight }}>{props.corner?.(getDate(index))}</div>
            {pillCount > 0 && (
              <p className="pr-[7px]" style={{ lineHeight: `${pillHeight + PILL_GAP}px` }}>
                all-day
              </p>
            )}
          </div>
        </div>

        <div className="relative" style={{ height: EDGE + 24 * hourHeight + END_EDGE }}>
          <SnapPoints
            block={Math.floor((index - days.first) / SNAP_BLOCK)}
            count={days.last - days.first + 1}
            columnWidth={columnWidth}
            gutter={gutter}
            stopsAtEach={columnCount <= 3}
          />
          {shown.map((day) => (
            <div
              key={day}
              role="group"
              aria-label={formatFullDate(getDate(day))}
              inert={!isVisible(day)}
              className={`absolute inset-y-0 ${style.hasColumnLines ? 'hairline-l' : ''}`}
              style={{
                left: `calc(${gutter} + ${getPosition(day)}px)`,
                width: columnWidth,
              }}
            >
              {HOURS.map((hour) => (
                <div
                  key={hour}
                  aria-hidden
                  className="hairline-t absolute inset-x-0"
                  style={{ top: getTop(hour * 60) }}
                />
              ))}
              {showsNow && (
                <div
                  aria-hidden
                  className={`absolute inset-x-0 h-0.5 -translate-y-1/2 bg-accent ${isToday(day) ? 'z-10' : 'opacity-15'}`}
                  style={{ top: getTop(nowMinutes) }}
                >
                  {isToday(day) && style.hasColumnLines && (
                    <span className="absolute top-1/2 -left-[3.5px] size-[7px] -translate-y-1/2 rounded-full bg-accent" />
                  )}
                </div>
              )}
              <DayBlocks
                entries={getEntries(day).filter(({ isAllDay }) => !isAllDay)}
                style={style}
              />
            </div>
          ))}
          <div
            className="sticky left-0 z-10 h-full bg-bg text-right text-[11px] text-label-2 tabular-nums"
            style={{ width: gutterCover }}
          >
            {HOURS.map(
              (hour) =>
                !(showsNow && Math.abs(getTop(hour * 60) - getTop(nowMinutes)) < BADGE_HEIGHT) && (
                  <span
                    key={hour}
                    className="absolute right-[7px] -translate-y-1/2 leading-4"
                    style={{ top: getTop(hour * 60) - 2 }}
                  >
                    {formatMinutes(hour * 60)}
                  </span>
                ),
            )}
            {showsNow && (
              <span
                className="absolute right-[5px] -translate-y-1/2 rounded-[5.5px] bg-accent px-[5px] text-[12px] leading-4 font-semibold text-on-accent"
                style={{ top: getTop(nowMinutes) }}
              >
                <span className="sr-only">Now </span>
                {formatMinutes(nowMinutes)}
              </span>
            )}
          </div>
        </div>
      </div>
    </main>
  )
}

/**
 * Where a sideways swipe can stop. More days than are rendered, because a strong swipe goes further
 * than those, and in blocks, because the points must not change while the browser scrolls to one.
 */
const SnapPoints = memo(function SnapPoints(props: {
  block: number
  count: number
  columnWidth: number
  gutter: string
  stopsAtEach: boolean
}) {
  const { block, count, columnWidth, gutter, stopsAtEach } = props
  const first = Math.max(0, (block - 1) * SNAP_BLOCK)
  const last = Math.min(count, (block + 2) * SNAP_BLOCK)
  return Array.from({ length: last - first }, (_, number) => (
    <div
      key={first + number}
      aria-hidden
      className={`absolute top-0 h-px w-px snap-start ${stopsAtEach ? 'snap-always' : ''}`}
      style={{ left: `calc(${gutter} + ${(first + number) * columnWidth}px)` }}
    />
  ))
})

function DayBlocks({ entries, style }: { entries: DayEntry<VisibleItem>[]; style: TimelineStyle }) {
  const { hourHeight, insetLeft, insetRight } = style
  const spans = entries.map(({ start, end }) => ({
    start,
    // Short entries keep a height that can be read.
    end: Math.max(end ?? 0, start + (MIN_BLOCK_HEIGHT / hourHeight) * 60),
  }))
  const places = layoutTimeline(spans)
  return (
    <ul className="absolute inset-y-0" style={{ left: insetLeft, right: insetRight - 1 }}>
      {entries.map((entry, number) => {
        const span = spans[number]
        const place = places[number]
        if (!span || !place) return null
        return (
          <TimelineBlock
            key={entry.id}
            entry={entry}
            place={place}
            fontSize={style.fontSize}
            top={EDGE + (span.start / 60) * hourHeight + 1.5}
            height={((span.end - span.start) / 60) * hourHeight - 2.5}
          />
        )
      })}
    </ul>
  )
}
