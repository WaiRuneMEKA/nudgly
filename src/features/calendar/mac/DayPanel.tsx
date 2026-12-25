import { useEffect, useRef } from 'react'
import type { LocalDate } from '../../../../shared/localTime'
import { getMonthIndex } from '../../../../shared/monthGrid'
import { setItemPanel, useOpenItem } from './openItem'
import { SmallMonth } from './SmallMonth'

interface Props {
  date: LocalDate
  today: LocalDate
  onSelectDate: (date: LocalDate) => void
}

/** Beside a day: its month, and the item that is open. In a narrow window it is not there. */
export function DayPanel({ date, today, onSelectDate }: Props) {
  const place = useRef<HTMLDivElement>(null)
  const isOpen = useOpenItem() !== null
  useEffect(() => {
    const element = place.current
    if (!element) return
    const update = () => {
      setItemPanel(element.offsetWidth > 0 ? element : null)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => {
      observer.disconnect()
      setItemPanel(null)
    }
  }, [])
  return (
    <aside
      aria-label="Day"
      className="absolute inset-y-0 right-0 hidden w-[387px] flex-col border-l border-mac-line bg-mac-panel pt-safe-top @4xl:flex"
    >
      <div className="mt-[68px] ml-[5px] w-49 shrink-0">
        <SmallMonth
          month={getMonthIndex(date)}
          today={today}
          selected={date}
          onSelect={onSelectDate}
          size="panel"
        />
      </div>
      <div ref={place} className="relative mt-7 min-h-0 flex-1" />
      {!isOpen && (
        <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-[17px] text-label-2">
          No Event Selected
        </p>
      )}
    </aside>
  )
}
