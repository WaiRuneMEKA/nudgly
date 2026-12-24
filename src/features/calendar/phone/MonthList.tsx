import { useCallback, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { getDayEntries } from '../../../../shared/calendarDays'
import { formatFullDate } from '../../../../shared/dateNames'
import type { LocalDate } from '../../../../shared/localTime'
import {
  countMonthWeeks,
  getDefaultDay,
  getMonthIndex,
  MONTH_COUNT,
} from '../../../../shared/monthGrid'
import { useCalendarData } from '../../../data/calendarData'
import { useScrollIndex } from '../../../lib/useScrollIndex'
import { useWindowWidth } from '../../../lib/useWindowSize'
import { getMonthPath } from '../paths'
import { ItemRow } from './ItemRow'
import { MonthDays } from './MonthDays'
import { MonthHeader } from './MonthHeader'
import { PhoneShell } from './PhoneShell'
import { WEEK_HEIGHTS } from './sizes'
import type { PhoneViewProps, WithMenu } from './types'

/** One month, and the items of the selected day below it. A swipe changes the month. */
export function MonthList({ date, today, timezone, menu }: PhoneViewProps & WithMenu) {
  const navigate = useNavigate()
  const { key } = useLocation()
  const { items, isReady } = useCalendarData()
  const scroller = useRef<HTMLDivElement>(null)
  const width = useWindowWidth()
  const target = getMonthIndex(date)

  const index = useScrollIndex({
    scroller,
    axis: 'x',
    getIndex: (position) => Math.min(MONTH_COUNT - 1, Math.max(0, Math.round(position / width))),
    getPosition: (month) => month * width,
    target,
    request: key,
    layout: width,
    onSettle(month) {
      if (month === target) return false
      void navigate(getMonthPath(getDefaultDay(month, today)), {
        replace: true,
      })
      return true
    },
  })

  const select = useCallback(
    (day: LocalDate) => {
      void navigate(getMonthPath(day), { replace: true })
    },
    [navigate],
  )
  const entries = useMemo(
    () => getDayEntries(items, { from: date, to: date, timezone }).get(date) ?? [],
    [items, date, timezone],
  )
  const months = [...new Set([index - 1, index, index + 1, target])].filter(
    (month) => month >= 0 && month < MONTH_COUNT,
  )

  return (
    <PhoneShell
      onToday={() => {
        void navigate('/', { replace: true })
      }}
    >
      <MonthHeader index={index} menu={menu} selected={date} />
      <div
        ref={scroller}
        className="hairline-b no-scrollbar relative shrink-0 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain transition-[height] duration-250"
        style={{ height: countMonthWeeks(index) * WEEK_HEIGHTS.list }}
      >
        <div className="relative h-full" style={{ width: MONTH_COUNT * width }}>
          {months.map((month) => (
            <div
              key={month}
              inert={month !== index}
              className="absolute top-0 snap-start snap-always"
              style={{ left: month * width, width }}
            >
              <MonthDays
                index={month}
                style="list"
                today={today}
                timezone={timezone}
                selected={date}
                onSelect={select}
              />
            </div>
          ))}
        </div>
      </div>
      <main
        // Another day starts at the top.
        key={date}
        aria-label={formatFullDate(date)}
        className="min-h-0 flex-1 overflow-y-auto pb-bottom-bar"
      >
        {entries.length > 0 && (
          <ul>
            {entries.map((entry) => (
              <ItemRow key={entry.id} entry={entry} />
            ))}
          </ul>
        )}
        {isReady && entries.length === 0 && (
          <p className="pt-16 text-center text-[20px] text-label-2">No Events</p>
        )}
      </main>
    </PhoneShell>
  )
}
