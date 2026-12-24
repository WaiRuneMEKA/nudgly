import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  formatMonthAndYear,
  getDayTitle,
  getMonthLabel,
  getShortDayTitle,
} from '../../../../shared/dateNames'
import type { LocalDate } from '../../../../shared/localTime'
import { useWindowWidth } from '../../../lib/useWindowSize'
import { getDayPath, getMonthPath } from '../paths'
import { PhoneShell } from './PhoneShell'
import { Timeline, type TimelineStyle } from './Timeline'
import { TopBar } from './TopBar'
import type { PhoneViewProps, WithMenu } from './types'
import { WeekStrip } from './WeekStrip'

const GUTTER = 53
const SINGLE: TimelineStyle = {
  hourHeight: 50,
  titleHeight: 39,
  pillHeight: 29,
  insetLeft: 5.5,
  insetRight: 3,
  gutterWidth: GUTTER,
  hasColumnLines: false,
  hasGutterLine: true,
  fontSize: 13,
}
const DOUBLE: TimelineStyle = {
  ...SINGLE,
  insetLeft: 2.5,
  hasColumnLines: true,
}

/** One day, or two next to each other, with the week above. */
export function DayView({
  date,
  today,
  timezone,
  menu,
  dayCount,
}: PhoneViewProps & WithMenu & { dayCount: 1 | 2 }) {
  const navigate = useNavigate()
  const [nowRequest, setNowRequest] = useState(0)
  const width = useWindowWidth()
  const isSingle = dayCount === 1
  // Whole pixels, because WebKit leaves out thin lines at other positions.
  const columnWidth = Math.floor((width - GUTTER) / dayCount)
  const open = useCallback(
    (day: LocalDate) => {
      void navigate(getDayPath(day), { replace: true })
    },
    [navigate],
  )

  return (
    <PhoneShell
      place={{ view: 'day', style: String(dayCount), date }}
      onToday={() => {
        setNowRequest(nowRequest + 1)
        open(today)
      }}
    >
      <header className="hairline-b relative z-10 shrink-0 bg-bar pt-bar-top">
        <h1 className="sr-only">{getDayTitle(date)}</h1>
        <TopBar
          back={{
            to: getMonthPath(date),
            label: getMonthLabel(date, today),
            name: formatMonthAndYear(date),
          }}
          menu={menu}
          date={date}
        />
        <WeekStrip date={date} today={today} dayCount={dayCount} onSelect={open} />
      </header>
      <Timeline
        first={date}
        today={today}
        timezone={timezone}
        columnWidth={columnWidth}
        style={isSingle ? SINGLE : { ...DOUBLE, gutterWidth: width - 2 * columnWidth }}
        nowRequest={nowRequest}
        className="pb-bottom-bar"
        renderTitle={(day) => (
          <p
            className="pt-[3px] text-center text-[15px] leading-[30px] font-semibold"
            // Centered on the screen, not in the column.
            style={isSingle ? { marginLeft: -GUTTER } : undefined}
          >
            {isSingle ? getDayTitle(day) : getShortDayTitle(day)}
          </p>
        )}
        onFirstChange={(day) => {
          open(day)
          return true
        }}
      />
    </PhoneShell>
  )
}
