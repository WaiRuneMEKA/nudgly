import { useRef } from 'react'
import { useLocation } from 'react-router'
import { formatFullDate, getDayNumber } from '../../../../shared/dateNames'
import { addDays, countDays, getWeekStart, type LocalDate } from '../../../../shared/localTime'
import { FIRST_DATE, isCalendarDate, LAST_DATE } from '../../../../shared/monthGrid'
import { WEEKDAYS } from '../../../../shared/weekdays'
import { useScrollIndex } from '../../../lib/useScrollIndex'
import { useWindowWidth } from '../../../lib/useWindowSize'
import { useWindow } from './useWindow'

const FIRST_WEEK = getWeekStart(FIRST_DATE)
const getWeek = (date: LocalDate) => countDays(FIRST_WEEK, getWeekStart(date)) / 7
const WEEK_LIMITS = { first: 0, last: getWeek(LAST_DATE) }
const WEEK_RADIUS = 200

interface Props {
  date: LocalDate
  today: LocalDate
  /** How many days from the date on are open. */
  dayCount: 1 | 2
  onSelect: (date: LocalDate) => void
}

/** The week of the open day. A swipe goes to the same weekday of another week. */
export function WeekStrip({ date, today, dayCount, onSelect }: Props) {
  const { key } = useLocation()
  const scroller = useRef<HTMLDivElement>(null)
  const width = useWindowWidth()
  const target = getWeek(date)
  const weeks = useWindow(target, WEEK_RADIUS, WEEK_LIMITS)

  const index = useScrollIndex({
    scroller,
    axis: 'x',
    getIndex: (position) =>
      Math.min(weeks.last, Math.max(weeks.first, weeks.first + Math.round(position / width))),
    getPosition: (week) => (week - weeks.first) * width,
    target,
    request: key,
    layout: `${width} ${weeks.first}`,
    onSettle(week) {
      const next = addDays(date, (week - target) * 7)
      if (week === target || !isCalendarDate(next)) return false
      onSelect(next)
      return true
    },
  })
  const shown = [...new Set([index - 1, index, index + 1, target])].filter(
    (week) => week >= weeks.first && week <= weeks.last,
  )
  const lastDay = addDays(date, dayCount - 1)

  return (
    <div>
      <ul aria-hidden data-part="weekdays" className="grid h-[17px] grid-cols-7 text-center">
        {WEEKDAYS.map((day) => (
          <li
            key={day.name}
            className={`text-[10px] leading-[15px] font-semibold ${day.isWeekend ? 'text-label-2' : ''}`}
          >
            {day.letter}
          </li>
        ))}
      </ul>
      <div
        ref={scroller}
        role="group"
        aria-label="Week"
        className="no-scrollbar h-[50px] snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain"
      >
        <div className="relative h-full" style={{ width: (weeks.last - weeks.first + 1) * width }}>
          {shown.map((week) => (
            <div
              key={week}
              inert={week !== index}
              data-part={week === index ? 'strip' : undefined}
              className="absolute inset-y-0 grid snap-start snap-always grid-cols-7"
              style={{ left: (week - weeks.first) * width, width }}
            >
              {WEEKDAYS.map(({ isWeekend, name }, weekday) => {
                const day = addDays(FIRST_WEEK, week * 7 + weekday)
                if (!isCalendarDate(day)) return <span key={name} />
                const isSelected = day === date
                const isOpen = day >= date && day <= lastDay
                let color = isWeekend ? 'text-label-2' : ''
                if (day === today) color = isSelected ? 'bg-accent text-on-accent' : 'text-accent'
                else if (isSelected) color = 'bg-label text-bg'
                return (
                  <button
                    key={name}
                    type="button"
                    aria-label={formatFullDate(day)}
                    aria-current={day === today ? 'date' : undefined}
                    aria-pressed={isOpen}
                    onClick={() => {
                      onSelect(day)
                    }}
                    className="press relative flex h-11 justify-center pt-1"
                  >
                    {dayCount > 1 && isOpen && (
                      <span
                        aria-hidden
                        className={`absolute top-[3px] h-[37px] bg-label/6 ${isSelected ? 'right-0 left-[calc(50%-18.5px)] rounded-l-full' : 'right-[calc(50%-23px)] left-0 rounded-r-full'}`}
                      />
                    )}
                    <span
                      data-part="number"
                      className={`relative flex size-[35px] items-center justify-center rounded-full text-[18px] ${isSelected ? 'font-semibold' : ''} ${color}`}
                    >
                      {getDayNumber(day)}
                    </span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
