import { ChevronLeft, LayoutList, Plus, Search } from 'lucide-react'
import { Link } from 'react-router'
import type { MonthTitle } from '../../../shared/monthTitle'
import { WEEKDAYS } from '../../../shared/weekdays'
import { IconButton } from '../../components/IconButton'

export function PhoneCalendar({ title }: { title: MonthTitle }) {
  return (
    // The bars stick inside the scroll container so that content passes under them.
    <div data-layout="phone" className="flex h-full flex-col overflow-y-auto bg-bg">
      <header className="hairline-b sticky top-0 z-10 shrink-0 bg-bar pt-safe-top pr-safe-right pl-safe-left backdrop-blur-xl">
        <div className="flex h-11 items-center justify-between pr-1.5">
          <button
            type="button"
            disabled
            aria-label={`Show year ${title.year}`}
            className="flex h-11 min-w-11 items-center gap-0.5 pr-3 pl-1 text-accent"
          >
            <ChevronLeft aria-hidden size={28} strokeWidth={2} />
            {title.year}
          </button>
          <div className="flex gap-1.5">
            <IconButton icon={LayoutList} label="Change view" />
            <IconButton icon={Search} label="Search" />
            <IconButton icon={Plus} label="Add" />
          </div>
        </div>
        <h1 className="px-5 pt-1 pb-2 text-[34px] leading-[41px] font-bold">{title.month}</h1>
        <ul aria-label="Days of the week" className="grid h-5 grid-cols-7 text-center text-[11px]">
          {WEEKDAYS.map((day) => (
            <li key={day.name} className={`font-medium ${day.isWeekend ? 'text-label-2' : ''}`}>
              <span aria-hidden>{day.letter}</span>
              <span className="sr-only">{day.name}</span>
            </li>
          ))}
        </ul>
      </header>

      <main className="flex-1" />

      <nav
        aria-label="Calendar"
        className="hairline-t sticky bottom-0 z-10 shrink-0 bg-bar pr-safe-right pb-safe-bottom pl-safe-left text-accent backdrop-blur-xl"
      >
        <div className="grid h-[49px] grid-cols-3">
          <button type="button" disabled className="justify-self-start px-4">
            Today
          </button>
          <Link to="/calendars" className="flex items-center justify-self-center px-4">
            Calendars
          </Link>
          <Link to="/tasks" className="flex items-center justify-self-end px-4">
            Tasks
          </Link>
        </div>
      </nav>
    </div>
  )
}
