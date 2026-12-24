import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import {
  formatFullDate,
  formatMonthAndYear,
  formatShortMonth,
  getDayNumber,
} from '../../shared/dateNames'
import { addDays, getLocalDate, type LocalDate } from '../../shared/localTime'
import { getMonthIndex, getMonthStart, getMonthWeeks } from '../../shared/monthGrid'
import { FIRST_ITEM_DATE, LAST_ITEM_DATE } from '../../shared/schedule'
import { WEEKDAYS } from '../../shared/weekdays'
import { prefersReducedMotion, startScene, type Scene } from '../lib/motion'
import { getDeviceTimezone } from '../lib/timezone'

const FIRST_MONTH = getMonthIndex(FIRST_ITEM_DATE)
const LAST_MONTH = getMonthIndex(LAST_ITEM_DATE)
const MONTHS = Array.from({ length: 12 }, (_, month) => month)
const KEY_DAYS: Partial<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
}

interface Props {
  label: string
  value: LocalDate
  onChange: (date: LocalDate) => void
}

/** The next month comes from the side, and the one before leaves on the other. */
function useMonthMotion(grid: RefObject<HTMLElement | null>, month: number) {
  const last = useRef<{ month: number; element: HTMLElement; height: number } | null>(null)
  const scene = useRef<Scene | null>(null)
  useLayoutEffect(() => {
    const host = grid.current
    const element = host?.querySelector<HTMLElement>(':scope > :not([data-ghost])')
    if (!host || !element) return
    const before = last.current
    last.current = { month, element, height: element.offsetHeight }
    if (!before || before.month === month || prefersReducedMotion()) return
    scene.current?.finish()
    const next = startScene()
    scene.current = next
    const side = month > before.month ? 100 : -100
    next.setStyle(host, 'overflow', 'hidden')
    next.addGhost(host, before.element)
    next.setStyle(before.element, 'position', 'absolute')
    next.setStyle(before.element, 'inset', '0 0 auto')
    next.animate(before.element, [
      { transform: 'translateX(0)' },
      { transform: `translateX(${-side}%)` },
    ])
    next.animate(element, [{ transform: `translateX(${side}%)` }, { transform: 'translateX(0)' }])
    if (before.height !== element.offsetHeight) {
      next.animate(host, [
        { height: `${before.height}px` },
        { height: `${element.offsetHeight}px` },
      ])
    }
  }, [grid, month])
}

/**
 * The month of iOS date fields. The one of the system follows the region of the phone, and can show
 * years of the Buddhist calendar.
 */
export function DatePicker({ label, value, onChange }: Props) {
  const [month, setMonth] = useState(() => getMonthIndex(value))
  const [choosesMonth, setChoosesMonth] = useState(false)
  /** The day that the arrow keys went to */
  const [focused, setFocused] = useState<LocalDate | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  useMonthMotion(grid, month)
  const today = getLocalDate(new Date(), getDeviceTimezone())

  useEffect(() => {
    if (focused !== null) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }, [focused])

  const go = (next: number) => {
    setMonth(Math.min(LAST_MONTH, Math.max(FIRST_MONTH, next)))
    setFocused(null)
  }
  const step = choosesMonth ? 12 : 1
  const unit = choosesMonth ? 'year' : 'month'
  // One day can be reached with Tab, the others with the arrow keys.
  const tabStop = [focused, value].find((date) => date !== null && getMonthIndex(date) === month)
  const handleKey = (event: KeyboardEvent) => {
    const days = KEY_DAYS[event.key]
    if (days === undefined) return
    event.preventDefault()
    const next = addDays(tabStop ?? getMonthStart(month), days)
    if (next < FIRST_ITEM_DATE || next > LAST_ITEM_DATE) return
    setMonth(getMonthIndex(next))
    setFocused(next)
  }

  return (
    <div role="group" aria-label={`${label}, calendar`} className="px-[6.5px] pt-[13px] pb-3.5">
      <div className="-mr-[5.5px] flex h-11 items-center gap-0.5">
        <button
          type="button"
          aria-expanded={choosesMonth}
          onClick={() => {
            setChoosesMonth(!choosesMonth)
          }}
          className="press mr-auto flex h-11 items-center gap-1 px-3.5 font-semibold"
        >
          <span aria-live="polite">{formatMonthAndYear(getMonthStart(month))}</span>
          <ChevronRight
            aria-hidden
            size={20}
            strokeWidth={2.75}
            className={`text-accent transition-transform ${choosesMonth ? 'rotate-90' : ''}`}
          />
        </button>
        <button
          type="button"
          aria-label={`Previous ${unit}`}
          disabled={month - step < FIRST_MONTH}
          onClick={() => {
            go(month - step)
          }}
          className="press flex size-11 items-center justify-center text-accent disabled:text-label-3"
        >
          <ChevronLeft aria-hidden size={28} strokeWidth={2.1} />
        </button>
        <button
          type="button"
          aria-label={`Next ${unit}`}
          disabled={month + step > LAST_MONTH}
          onClick={() => {
            go(month + step)
          }}
          className="press flex size-11 items-center justify-center text-accent disabled:text-label-3"
        >
          <ChevronRight aria-hidden size={28} strokeWidth={2.1} />
        </button>
      </div>

      {choosesMonth ? (
        <div className="grid grid-cols-3 pt-2">
          {MONTHS.map((number) => {
            const index = month - (month % 12) + number
            return (
              <button
                key={number}
                type="button"
                aria-label={formatMonthAndYear(getMonthStart(index))}
                aria-pressed={index === month}
                onClick={() => {
                  go(index)
                  setChoosesMonth(false)
                }}
                className={`flex h-13 items-center justify-center text-[20px] ${index === month ? 'font-semibold text-accent' : ''}`}
              >
                {formatShortMonth(getMonthStart(index))}
              </button>
            )
          })}
        </div>
      ) : (
        <>
          <ul aria-hidden className="grid h-[33px] grid-cols-7 pt-3.5 text-center">
            {WEEKDAYS.map(({ name, short }) => (
              <li key={name} className="text-[13px] leading-4 font-semibold text-label-3 uppercase">
                {short}
              </li>
            ))}
          </ul>
          <div ref={grid} onKeyDown={handleKey} className="relative">
            <div key={month}>
              {getMonthWeeks(month).map((week, number) => (
                <div key={number} className="grid h-[52.7px] grid-cols-7">
                  {week.map((date, weekday) =>
                    date === null ? (
                      <span key={weekday} />
                    ) : (
                      <button
                        key={weekday}
                        type="button"
                        aria-label={formatFullDate(date)}
                        aria-pressed={date === value}
                        aria-current={date === today ? 'date' : undefined}
                        tabIndex={date === (tabStop ?? getMonthStart(month)) ? 0 : -1}
                        onClick={() => {
                          onChange(date)
                        }}
                        className="flex items-center justify-center"
                      >
                        <span
                          className={`flex aspect-square w-full max-w-11 items-center justify-center rounded-full text-[20px] transition-colors duration-200 ${date === value ? 'bg-accent font-semibold text-on-accent' : ''} ${date === today && date !== value ? 'text-accent' : ''}`}
                        >
                          {getDayNumber(date)}
                        </span>
                      </button>
                    ),
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
