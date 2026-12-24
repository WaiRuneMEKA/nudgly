import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { formatShortMonth } from '../../../../shared/dateNames'
import { getWeekday } from '../../../../shared/localTime'
import {
  findIndexAt,
  getDefaultDay,
  getMonthIndex,
  getMonthOffsets,
  getMonthStart,
  MONTH_COUNT,
} from '../../../../shared/monthGrid'
import { useScrollIndex } from '../../../lib/useScrollIndex'
import { useWindowHeight } from '../../../lib/useWindowSize'
import { getMonthPath } from '../paths'
import { getRowName } from './calendarMotion'
import { MonthDays } from './MonthDays'
import { MonthHeader } from './MonthHeader'
import { PhoneShell } from './PhoneShell'
import { WEEK_HEIGHTS, type MonthStyle } from './sizes'
import type { PhoneViewProps, WithMenu } from './types'

const HEADING_HEIGHT = 29
const MIN_WEEKS = 4
/** Months that are ready above and below the screen. */
const SPARE_MONTHS = 2

/** Where the months were scrolled to, in weeks, for another style of the same page */
export interface MonthAnchor {
  request: string
  month: number
  weeks: number
}

interface Props extends PhoneViewProps, WithMenu {
  style: Exclude<MonthStyle, 'list'>
  anchorRef: RefObject<MonthAnchor | null>
}

/**
 * All months below each other. Only those near the screen are rendered, at positions that never
 * change, because iOS jumps when content is added above while scrolling.
 */
export function MonthScroll({ date, today, timezone, style, menu, anchorRef }: Props) {
  const navigate = useNavigate()
  const { key } = useLocation()
  const scroller = useRef<HTMLDivElement>(null)
  const weekHeight = WEEK_HEIGHTS[style]
  const offsets = useMemo(() => getMonthOffsets(weekHeight, HEADING_HEIGHT), [weekHeight])
  const target = getMonthIndex(date)

  const index = useScrollIndex({
    scroller,
    axis: 'y',
    // The heading of the month at the top is hidden behind the header.
    getIndex: (position) => findIndexAt(offsets, position + HEADING_HEIGHT / 2),
    getPosition: (month) => (offsets[month] ?? 0) + HEADING_HEIGHT,
    target,
    request: key,
    onSettle(month) {
      if (month === target) return false
      void navigate(getMonthPath(getDefaultDay(month, today)), {
        replace: true,
      })
      return true
    },
  })

  useLayoutEffect(() => {
    const element = scroller.current
    const anchor = anchorRef.current
    if (!element) return
    if (anchor?.request === key) {
      const top = (offsets[anchor.month] ?? 0) + HEADING_HEIGHT + anchor.weeks * weekHeight
      element.scrollTo({ top, behavior: 'instant' })
    }
    anchorRef.current = null
    return () => {
      const month = findIndexAt(offsets, element.scrollTop + HEADING_HEIGHT / 2)
      const weeks = (element.scrollTop - (offsets[month] ?? 0) - HEADING_HEIGHT) / weekHeight
      anchorRef.current = { request: key, month, weeks }
    }
  }, [key, offsets, weekHeight, anchorRef])

  const screenMonths = Math.ceil(useWindowHeight() / (MIN_WEEKS * weekHeight + HEADING_HEIGHT))
  const isNear = (month: number, center: number) =>
    month >= center - SPARE_MONTHS && month <= center + screenMonths + SPARE_MONTHS
  const months: number[] = []
  for (const center of index === target ? [index] : [index, target]) {
    for (let month = center - SPARE_MONTHS; isNear(month, center); month++) {
      if (month >= 0 && month < MONTH_COUNT && !months.includes(month)) months.push(month)
    }
  }

  return (
    <PhoneShell
      place={{ view: 'month', style, date }}
      onToday={() => {
        void navigate('/', { replace: true })
      }}
    >
      <div ref={scroller} className="no-scrollbar h-full overflow-y-auto" data-scroller>
        <MonthHeader index={index} menu={menu} selected={date} />
        <main
          className="relative mb-bottom-bar"
          style={{ height: offsets[MONTH_COUNT], overflowAnchor: 'none' }}
        >
          {months
            .sort((a, b) => a - b)
            .map((month) => {
              const first = getMonthStart(month)
              return (
                <div key={month} className="absolute inset-x-0" style={{ top: offsets[month] }}>
                  <h2
                    data-row={getRowName(month, 'title')}
                    className="flex w-1/7 items-end justify-center pb-0.5 text-[20px] leading-[25px] font-semibold"
                    style={{
                      height: HEADING_HEIGHT,
                      marginLeft: `${(getWeekday(first) / 7) * 100}%`,
                    }}
                  >
                    {formatShortMonth(first)}
                  </h2>
                  <MonthDays index={month} style={style} today={today} timezone={timezone} />
                </div>
              )
            })}
        </main>
      </div>
    </PhoneShell>
  )
}
