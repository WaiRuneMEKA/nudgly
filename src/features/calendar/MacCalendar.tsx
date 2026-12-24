import { ChevronLeft, ChevronRight, PanelLeft, Plus, Search, Settings } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { formatMonth, getYear } from '../../../shared/dateNames'
import type { LocalDate } from '../../../shared/localTime'
import { WEEKDAYS } from '../../../shared/weekdays'
import { LayerLink } from '../../components/LayerLink'
import { SegmentedControl } from '../../components/SegmentedControl'
import { useMediaQuery } from '../../lib/useMediaQuery'

const VIEWS = ['Day', 'Week', 'Month', 'Year'] as const

/** Open on wide windows, closed on narrow ones. A manual choice lasts until that changes. */
function useSidebar() {
  const isWide = useMediaQuery('(min-width: 1024px)')
  const [choice, setChoice] = useState({ isWide, isOpen: isWide })
  const isOpen = choice.isWide === isWide ? choice.isOpen : isWide
  const toggle = () => {
    setChoice({ isWide, isOpen: !isOpen })
  }
  return { isOpen, toggle }
}

export function MacCalendar({ date }: { date: LocalDate }) {
  const sidebar = useSidebar()

  return (
    <div
      data-layout="mac"
      className="flex h-full bg-mac-weekday pr-safe-right pb-safe-bottom pl-safe-left text-[13px]"
    >
      {sidebar.isOpen && (
        <aside
          id="sidebar"
          aria-label="Sidebar"
          className="hairline-r flex w-55 shrink-0 flex-col bg-bg-grouped pt-safe-top"
        >
          <div className="flex h-13 items-center px-3">
            <button
              type="button"
              disabled
              aria-label="Add"
              className="flex size-7 items-center justify-center"
            >
              <Plus aria-hidden size={18} strokeWidth={1.75} />
            </button>
          </div>
          <h2 className="px-4 pt-1 text-[11px] font-semibold text-label-2">CALENDARS</h2>
          <LayerLink
            to="/settings"
            className="mx-2 mt-auto mb-2 flex h-7 items-center gap-1.5 rounded-md px-2"
          >
            <Settings aria-hidden size={16} strokeWidth={1.75} />
            Settings
          </LayerLink>
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col pt-safe-top">
        <header>
          <div className="grid h-13 grid-cols-[1fr_auto_1fr] items-center gap-3 px-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Sidebar"
                aria-expanded={sidebar.isOpen}
                aria-controls={sidebar.isOpen ? 'sidebar' : undefined}
                onClick={sidebar.toggle}
                className="flex size-7 items-center justify-center rounded-md"
              >
                <PanelLeft aria-hidden size={18} strokeWidth={1.75} />
              </button>
              <Link to="/tasks" className="flex h-7 items-center rounded-md bg-control px-3">
                Tasks
              </Link>
              {!sidebar.isOpen && (
                <LayerLink
                  to="/settings"
                  aria-label="Settings"
                  className="flex size-7 items-center justify-center rounded-md"
                >
                  <Settings aria-hidden size={18} strokeWidth={1.75} />
                </LayerLink>
              )}
            </div>
            <SegmentedControl label="View" options={VIEWS} selected="Month" size="compact" />
            <button
              type="button"
              disabled
              className="flex h-7 w-full max-w-44 items-center gap-1.5 justify-self-end rounded-md bg-control px-2 text-label-2"
            >
              <Search aria-hidden size={14} strokeWidth={2} />
              Search
            </button>
          </div>

          <div className="flex h-12 items-center justify-between px-3">
            <h1 className="text-[28px] leading-none">
              <span className="font-bold">{formatMonth(date)}</span> {getYear(date)}
            </h1>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled
                aria-label="Previous month"
                className="flex size-7 items-center justify-center rounded-md bg-control"
              >
                <ChevronLeft aria-hidden size={16} strokeWidth={2} />
              </button>
              <button type="button" disabled className="h-7 rounded-md bg-control px-3">
                Today
              </button>
              <button
                type="button"
                disabled
                aria-label="Next month"
                className="flex size-7 items-center justify-center rounded-md bg-control"
              >
                <ChevronRight aria-hidden size={16} strokeWidth={2} />
              </button>
            </div>
          </div>

          <ul
            aria-label="Days of the week"
            className="hairline-b grid h-7 grid-cols-7 items-center text-right text-[14px]"
          >
            {WEEKDAYS.map((day) => (
              <li key={day.name} className={`pr-2.5 ${day.isWeekend ? 'text-label-2' : ''}`}>
                <span aria-hidden>{day.short}</span>
                <span className="sr-only">{day.name}</span>
              </li>
            ))}
          </ul>
        </header>

        <main className="grid flex-1 grid-cols-7">
          <div className="col-start-1 bg-mac-weekend" />
          <div className="col-start-7 bg-mac-weekend" />
        </main>
      </div>
    </div>
  )
}
