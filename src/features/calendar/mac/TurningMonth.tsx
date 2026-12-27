import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { formatMonthAndYear } from '../../../../shared/dateNames'
import type { LocalDate } from '../../../../shared/localTime'
import { getMonthIndex, getMonthStart, MONTH_COUNT } from '../../../../shared/monthGrid'
import { SmallMonth } from './SmallMonth'

interface Props {
  date: LocalDate
  today: LocalDate
  onSelect: (date: LocalDate) => void
  size: 'sidebar' | 'panel'
}

/** What the one in the sidebar shows, for the next page with a sidebar */
let lastTurned: { from: LocalDate; month: number } | null = null

/** Shows the month of the date, until its own arrows turn it. */
export function TurningMonth({ date, today, onSelect, size }: Props) {
  const isSidebar = size === 'sidebar'
  const [turned, setTurned] = useState(
    (isSidebar ? lastTurned : null) ?? { from: date, month: getMonthIndex(date) },
  )
  const month = turned.from === date ? turned.month : getMonthIndex(date)
  const turn = (step: number) => {
    const next = { from: date, month: Math.min(Math.max(month + step, 0), MONTH_COUNT - 1) }
    setTurned(next)
    if (isSidebar) lastTurned = next
  }
  const icon = isSidebar ? { size: 20, strokeWidth: 1.5 } : { size: 16, strokeWidth: 2 }
  const arrow = 'flex size-6 items-center justify-center rounded-md text-label-2'
  return (
    <>
      <div
        className={`flex h-6 items-center justify-between ${isSidebar ? 'mr-[3px] mb-[9px]' : 'mb-1'}`}
      >
        <button
          type="button"
          aria-label="Show previous month"
          onClick={() => {
            turn(-1)
          }}
          className={arrow}
        >
          <ChevronLeft aria-hidden {...icon} />
        </button>
        <p className="font-semibold text-label-2">{formatMonthAndYear(getMonthStart(month))}</p>
        <button
          type="button"
          aria-label="Show next month"
          onClick={() => {
            turn(1)
          }}
          className={arrow}
        >
          <ChevronRight aria-hidden {...icon} />
        </button>
      </div>
      <SmallMonth month={month} today={today} selected={date} onSelect={onSelect} size={size} />
    </>
  )
}
