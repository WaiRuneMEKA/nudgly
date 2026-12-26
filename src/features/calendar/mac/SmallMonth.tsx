import { formatFullDate, getDayNumber } from '../../../../shared/dateNames'
import { addDays, getWeekStart, type LocalDate } from '../../../../shared/localTime'
import { getMonthIndex, getMonthStart, isCalendarDate } from '../../../../shared/monthGrid'
import { WEEKDAYS } from '../../../../shared/weekdays'

const SIZES = {
  sidebar: {
    week: 'h-[23.7px]',
    head: 'h-[23.7px]',
    day: 'size-[19px] text-[11px]',
  },
  panel: {
    week: 'h-[18.2px]',
    head: 'h-[18.2px]',
    day: 'size-[18px] text-[11px]',
  },
  year: {
    week: 'h-[25px]',
    head: 'h-[48px] pb-[13px]',
    day: 'size-6 text-[12.5px]',
  },
}

interface Props {
  /** See getMonthIndex */
  month: number
  today: LocalDate
  /** The day that the calendar shows */
  selected?: LocalDate
  onSelect: (date: LocalDate) => void
  size: keyof typeof SIZES
}

/** Six weeks of small numbers. A click opens the day. */
export function SmallMonth({ month, today, selected, onSelect, size }: Props) {
  const first = getWeekStart(getMonthStart(month))
  const { week, head, day } = SIZES[size]

  const renderDay = (date: LocalDate, isWeekend: boolean) => {
    const isOutside = getMonthIndex(date) !== month
    const number = getDayNumber(date)
    // In the year, these days have their own place in the month beside.
    if (!isCalendarDate(date) || (isOutside && size === 'year')) {
      return (
        <span aria-hidden className="text-label-3">
          {number}
        </span>
      )
    }
    const isToday = date === today && !isOutside
    let color = isWeekend ? 'text-label-2' : 'text-label'
    if (isOutside) color = 'text-label-3'
    // Beside a day, only that day has a circle.
    if (isToday && size === 'panel' && selected !== today) color = 'text-accent'
    else if (isToday) {
      color = `bg-accent ${size === 'sidebar' ? 'text-mac-sidebar-today' : 'text-on-accent'}`
    } else if (date === selected && !isOutside) color = 'bg-label text-bg'
    return (
      <button
        type="button"
        aria-label={formatFullDate(date)}
        aria-current={date === today ? 'date' : undefined}
        aria-pressed={selected === undefined ? undefined : date === selected}
        onClick={() => {
          onSelect(date)
        }}
        className={`flex items-center justify-center rounded-full ${day} ${color}`}
      >
        {number}
      </button>
    )
  }

  return (
    <div className={`font-semibold tabular-nums ${day.split(' ')[1] ?? ''}`}>
      <div aria-hidden className={`grid grid-cols-7 items-center text-center text-label-2 ${head}`}>
        {WEEKDAYS.map(({ name, letter }) => (
          <span key={name}>{letter}</span>
        ))}
      </div>
      {Array.from({ length: 6 }, (_, row) => (
        <div key={row} className={`grid grid-cols-7 items-center justify-items-center ${week}`}>
          {WEEKDAYS.map(({ name, isWeekend }, column) => (
            <div key={name} className="flex justify-center">
              {renderDay(addDays(first, row * 7 + column), isWeekend)}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
