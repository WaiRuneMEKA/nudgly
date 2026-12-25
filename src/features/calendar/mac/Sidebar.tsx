import { Check, Settings } from 'lucide-react'
import { getContrast } from '../../../../shared/itemColors'
import type { LocalDate } from '../../../../shared/localTime'
import { LayerLink } from '../../../components/LayerLink'
import { useCalendarData } from '../../../data/calendarData'
import { TurningMonth } from './TurningMonth'

function CalendarList() {
  const { categories, setCategoryVisible } = useCalendarData()
  return (
    <ul aria-label="Calendars" className="min-h-0 flex-1 overflow-y-auto">
      {categories
        .filter(({ archived_at }) => archived_at === null)
        .map(({ id, name, color, is_visible }) => (
          <li key={id}>
            <button
              type="button"
              role="checkbox"
              aria-checked={is_visible}
              onClick={() => {
                setCategoryVisible(id, !is_visible)
              }}
              className="flex h-8 w-full items-center gap-2.5 pr-3 pl-[26px] text-left"
            >
              <span
                aria-hidden
                className={`flex size-3.5 shrink-0 items-center justify-center rounded-[3.5px] border ${getContrast(color, '#FFFFFF') < 3 ? 'text-check-dark' : 'text-check-light'}`}
                style={{
                  // A white calendar has an edge on a white sidebar.
                  borderColor: `color-mix(in srgb, ${color}, var(--label) 12%)`,
                  backgroundColor: is_visible ? color : undefined,
                }}
              >
                {is_visible && <Check size={10} strokeWidth={3.5} />}
              </span>
              <span className="min-w-0 truncate">{name}</span>
            </button>
          </li>
        ))}
    </ul>
  )
}

interface DateProps {
  date: LocalDate
  today: LocalDate
  onSelectDate: (date: LocalDate) => void
}

function MiniMonth({ date, today, onSelectDate }: DateProps) {
  return (
    <section
      aria-label="Mini calendar"
      className="mx-[21px] shrink-0 border-t border-mac-line-strong pt-5 pb-3 [@media(max-height:560px)]:hidden"
    >
      <TurningMonth date={date} today={today} onSelect={onSelectDate} size="sidebar" />
    </section>
  )
}

export function Sidebar(props: DateProps) {
  return (
    <aside
      id="sidebar"
      aria-label="Sidebar"
      className="flex w-57 shrink-0 flex-col bg-mac-panel pt-safe-top"
    >
      <div className="flex h-13 shrink-0 items-center px-3">
        <LayerLink
          to="/settings"
          aria-label="Settings"
          className="flex size-7 items-center justify-center rounded-md"
        >
          <Settings aria-hidden size={18} strokeWidth={1.75} />
        </LayerLink>
      </div>
      <div className="flex h-8 shrink-0 items-center justify-between pr-3 pl-6 text-[11px]">
        <h2 className="font-semibold text-label-2">CALENDARS</h2>
        <LayerLink
          to="/calendars"
          aria-label="Edit Calendars"
          className="flex h-6 items-center rounded-md px-1.5 text-label-2"
        >
          Edit
        </LayerLink>
      </div>
      <CalendarList />
      <MiniMonth {...props} />
    </aside>
  )
}
