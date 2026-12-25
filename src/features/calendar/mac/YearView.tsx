import { formatMonth } from '../../../../shared/dateNames'
import type { LocalDate } from '../../../../shared/localTime'
import { getMonthIndex, getMonthStart } from '../../../../shared/monthGrid'
import { SmallMonth } from './SmallMonth'

interface Props {
  date: LocalDate
  today: LocalDate
  onOpenMonth: (first: LocalDate) => void
  onOpenDay: (date: LocalDate) => void
}

export function YearView({ date, today, onOpenMonth, onOpenDay }: Props) {
  const january = getMonthIndex(`${date.slice(0, 4)}-01-01`)
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="grid grid-cols-2 gap-x-[42px] px-[42px] pt-2 @2xl:grid-cols-3 @5xl:grid-cols-4">
        {Array.from({ length: 12 }, (_, index) => {
          const first = getMonthStart(january + index)
          return (
            <section key={first} aria-label={formatMonth(first)} className="h-[261px]">
              <h2>
                <button
                  type="button"
                  onClick={() => {
                    onOpenMonth(first)
                  }}
                  className="ml-2 flex h-11 items-center rounded-md px-1.5 text-[20px] text-accent"
                >
                  {formatMonth(first)}
                </button>
              </h2>
              <SmallMonth month={january + index} today={today} onSelect={onOpenDay} size="year" />
            </section>
          )
        })}
      </div>
    </div>
  )
}
