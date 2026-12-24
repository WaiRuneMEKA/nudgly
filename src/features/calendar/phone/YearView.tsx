import { memo, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import {
  formatMonthAndYear,
  formatShortMonth,
  getDayNumber,
  getYear,
} from '../../../../shared/dateNames'
import type { LocalDate } from '../../../../shared/localTime'
import {
  FIRST_YEAR,
  getDefaultDay,
  getMonthIndex,
  getMonthStart,
  getMonthWeeks,
  LAST_YEAR,
} from '../../../../shared/monthGrid'
import { useScrollIndex } from '../../../lib/useScrollIndex'
import { useWindowHeight } from '../../../lib/useWindowSize'
import { getMonthPath, getYearPath } from '../paths'
import { PhoneShell } from './PhoneShell'
import { TopBar } from './TopBar'

const YEAR_HEIGHT = 690
const YEAR_COUNT = LAST_YEAR - FIRST_YEAR + 1
const MONTHS = Array.from({ length: 12 }, (_, month) => month)

const SmallMonth = memo(function SmallMonth({ index, today }: { index: number; today: LocalDate }) {
  const first = getMonthStart(index)
  const isCurrent = getMonthIndex(today) === index
  return (
    <Link
      to={getMonthPath(getDefaultDay(index, today))}
      aria-label={formatMonthAndYear(first)}
      aria-current={isCurrent ? 'date' : undefined}
      data-small-month={index}
      className="press block"
    >
      <span
        data-part="small-title"
        className={`block pl-[2.5px] text-[20px] leading-6 font-semibold ${isCurrent ? 'text-accent' : ''}`}
      >
        {formatShortMonth(first)}
      </span>
      <span aria-hidden data-part="small-days" className="-mt-px block">
        {getMonthWeeks(index).map((week, number) => (
          <span key={number} className="grid h-[17.65px] grid-cols-7 items-center">
            {week.map((date, weekday) => (
              <span
                key={weekday}
                className={`flex h-[15.5px] items-center justify-center text-[10px] font-medium tracking-tight ${date === today ? 'mx-auto w-[15.5px] rounded-full bg-accent text-on-accent' : ''}`}
              >
                {date && getDayNumber(date)}
              </span>
            ))}
          </span>
        ))}
      </span>
    </Link>
  )
})

/** Years below each other, with twelve small months each. */
export function YearView({ date, today }: { date: LocalDate; today: LocalDate }) {
  const navigate = useNavigate()
  const { key } = useLocation()
  const scroller = useRef<HTMLDivElement>(null)
  const target = Number(getYear(date)) - FIRST_YEAR

  const index = useScrollIndex({
    scroller,
    axis: 'y',
    getIndex: (position) =>
      Math.min(YEAR_COUNT - 1, Math.max(0, Math.floor((position + YEAR_HEIGHT / 3) / YEAR_HEIGHT))),
    getPosition: (year) => year * YEAR_HEIGHT,
    target,
    request: key,
    onSettle(year) {
      if (year === target) return false
      void navigate(getYearPath(String(FIRST_YEAR + year)), { replace: true })
      return true
    },
  })
  const screens = Math.ceil(useWindowHeight() / YEAR_HEIGHT)
  const years: number[] = []
  for (const center of index === target ? [index] : [index, target]) {
    for (let year = center - 1; year <= center + screens; year++) {
      if (year >= 0 && year < YEAR_COUNT && !years.includes(year)) years.push(year)
    }
  }

  return (
    <PhoneShell
      place={{ view: 'year', style: '', date }}
      onToday={() => {
        void navigate(getYearPath(today), { replace: true })
      }}
    >
      <div
        ref={scroller}
        className="no-scrollbar h-full overflow-x-hidden overflow-y-auto"
        data-scroller
      >
        <header className="sticky top-0 z-10 bg-bar pt-bar-top backdrop-blur-xl">
          <h1 className="sr-only">Year {FIRST_YEAR + index}</h1>
          <TopBar date={date} />
        </header>
        <main
          className="relative mb-bottom-bar"
          style={{ height: YEAR_COUNT * YEAR_HEIGHT, overflowAnchor: 'none' }}
        >
          {years
            .sort((a, b) => a - b)
            .map((year) => {
              const isCurrent = String(FIRST_YEAR + year) === getYear(today)
              return (
                <section
                  key={year}
                  data-part="year"
                  aria-label={String(FIRST_YEAR + year)}
                  className="absolute inset-x-0 px-[22.5px]"
                  style={{ top: year * YEAR_HEIGHT, height: YEAR_HEIGHT }}
                >
                  <h2
                    className={`hairline-b mx-[1.5px] h-[65px] pt-[18px] text-[34px] leading-[41px] font-bold ${isCurrent ? 'text-accent' : ''}`}
                  >
                    {FIRST_YEAR + year}
                  </h2>
                  <div className="grid auto-rows-[150px] grid-cols-3 gap-x-[7.5px] pt-2">
                    {MONTHS.map((month) => (
                      <SmallMonth key={month} index={year * 12 + month} today={today} />
                    ))}
                  </div>
                </section>
              )
            })}
        </main>
      </div>
    </PhoneShell>
  )
}
