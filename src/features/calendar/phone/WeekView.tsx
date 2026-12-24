import { useState } from 'react'
import { formatMonth, formatShortMonth, getColumnTitle } from '../../../../shared/dateNames'
import { addDays, getWeekday, type LocalDate } from '../../../../shared/localTime'
import { clampDate } from '../../../../shared/monthGrid'
import { WEEKDAYS } from '../../../../shared/weekdays'
import { Notices } from './PhoneShell'
import { Timeline, type TimelineStyle } from './Timeline'
import type { PhoneViewProps } from './types'

const COLUMN_WIDTH = 142
/** Days before the selected one, so that it is in the middle of the screen. */
const LEAD = 2
const STYLE: TimelineStyle = {
  hourHeight: 44,
  titleHeight: 49,
  pillHeight: 26,
  insetLeft: 2.5,
  insetRight: 3,
  gutterWidth: 43,
  hasColumnLines: true,
  hasGutterLine: false,
  fontSize: 12,
}

interface Props extends PhoneViewProps {
  /** Goes to a day. Returns whether that changed the address. */
  onDateChange: (date: LocalDate) => boolean
}

/** The iPhone on its side. The days go on sideways without an end. */
export function WeekView({ date, today, timezone, onDateChange }: Props) {
  const [nowRequest, setNowRequest] = useState(0)
  return (
    <div data-layout="phone" className="flex h-full flex-col bg-bg">
      <h1 className="sr-only">Week</h1>
      <Timeline
        first={clampDate(addDays(date, -LEAD))}
        today={today}
        timezone={timezone}
        columnWidth={COLUMN_WIDTH}
        style={STYLE}
        nowRequest={nowRequest}
        className="pb-safe-bottom"
        corner={(first) => (
          <button
            type="button"
            aria-label={`${formatMonth(first)}, go to today`}
            onClick={() => {
              setNowRequest(nowRequest + 1)
              onDateChange(today)
            }}
            className="hairline-b h-full w-full bg-bar pr-[6px] pb-1.5 text-right text-[20px] font-medium text-accent"
          >
            {formatShortMonth(first)}
          </button>
        )}
        renderTitle={(day) => {
          const { weekday, day: number } = getColumnTitle(day)
          const isWeekend = WEEKDAYS[getWeekday(day)]?.isWeekend
          return (
            <p
              className={`hairline-b flex h-full items-center justify-center gap-[7px] bg-bar pb-1 ${isWeekend ? 'text-label-2' : ''}`}
            >
              {weekday}
              <span
                className={
                  day === today
                    ? 'flex size-[30px] items-center justify-center rounded-full bg-accent font-semibold text-on-accent'
                    : '-ml-0.5'
                }
              >
                {number}
              </span>
            </p>
          )
        }}
        onFirstChange={(first) => onDateChange(clampDate(addDays(first, LEAD)))}
      />
      <div className="absolute inset-x-0 bottom-0 z-30 bg-bar pr-safe-right pl-safe-left">
        <Notices />
      </div>
    </div>
  )
}
