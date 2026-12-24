import type { ReactNode } from 'react'
import { formatMonth, getYear } from '../../../../shared/dateNames'
import type { LocalDate } from '../../../../shared/localTime'
import { getMonthStart } from '../../../../shared/monthGrid'
import { WEEKDAYS } from '../../../../shared/weekdays'
import { getYearPath } from '../paths'
import { TopBar } from './TopBar'

interface Props {
  index: number
  menu: ReactNode
  /** The selected day */
  selected: LocalDate
}

/** The year to go back to, the name of the month and the weekdays. */
export function MonthHeader({ index, menu, selected }: Props) {
  const date = getMonthStart(index)
  const year = getYear(date)
  return (
    <header className="hairline-b sticky top-0 z-10 shrink-0 bg-bar pt-bar-top pr-safe-right pl-safe-left backdrop-blur-xl">
      <TopBar
        back={{ to: getYearPath(date), label: year, name: `Year ${year}` }}
        menu={menu}
        date={selected}
      />
      <h1
        data-part="title"
        className="px-5 pt-[9px] text-[34px] leading-[41px] font-bold tracking-[-0.4px]"
      >
        {formatMonth(date)}
      </h1>
      <ul
        aria-label="Days of the week"
        data-part="weekdays"
        className="grid h-7 grid-cols-7 pt-[11px] text-center"
      >
        {WEEKDAYS.map((day) => (
          <li
            key={day.name}
            className={`text-[10px] leading-[14px] font-semibold ${day.isWeekend ? 'text-label-2' : ''}`}
          >
            <span aria-hidden>{day.letter}</span>
            <span className="sr-only">{day.name}</span>
          </li>
        ))}
      </ul>
    </header>
  )
}
