import { Check, Settings } from 'lucide-react'
import { getContrast } from '../../../../shared/itemColors'
import type { LocalDate } from '../../../../shared/localTime'
import { LayerLink } from '../../../components/LayerLink'
import { useCalendarData } from '../../../data/calendarData'
import { TurningMonth } from './TurningMonth'

interface ListProps {
  /** The calendar whose items stand out, also while it is hidden */
  chosenId: string | null
  onChoose: (id: string | null) => void
}

function CalendarList({ chosenId, onChoose }: ListProps) {
  const { categories, setCategoryVisible } = useCalendarData()
  return (
    <ul aria-label="Calendars" className="min-h-0 flex-1 overflow-y-auto pr-2.5 pl-[9px]">
      {categories
        .filter(({ archived_at }) => archived_at === null)
        .map(({ id, name, color, is_visible }) => {
          const isChosen = id === chosenId
          return (
            <li key={id} className="relative h-8">
              <button
                type="button"
                aria-label={`Highlight ${name}`}
                aria-pressed={isChosen}
                onClick={() => {
                  onChoose(isChosen ? null : id)
                }}
                className={`flex size-full items-center rounded-lg pr-2 pl-[33px] text-left ${isChosen ? 'bg-mac-sidebar-chosen text-mac-sidebar-accent' : ''}`}
              >
                <span className="min-w-0 truncate">{name}</span>
              </button>
              <button
                type="button"
                role="checkbox"
                aria-label={name}
                aria-checked={is_visible}
                onClick={() => {
                  setCategoryVisible(id, !is_visible)
                }}
                className="absolute inset-y-0 left-0 flex w-[31px] items-center rounded-lg pl-2"
              >
                <span
                  aria-hidden
                  className={`flex size-[15px] shrink-0 items-center justify-center rounded-[4px] border ${getContrast(color, '#FFFFFF') < 3 ? 'text-check-dark' : 'text-check-light'}`}
                  style={{
                    // A white calendar has an edge on a white sidebar.
                    borderColor: `color-mix(in srgb, ${color}, var(--label) 12%)`,
                    backgroundColor: is_visible ? color : undefined,
                  }}
                >
                  {is_visible && <Check size={11} strokeWidth={3.5} />}
                </span>
              </button>
            </li>
          )
        })}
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
    <section aria-label="Mini calendar" className="shrink-0 [@media(max-height:560px)]:hidden">
      <div className="mx-[19px] border-t border-mac-sidebar-line" />
      <div className="mr-2.5 ml-[13px] pt-[21px] pb-1">
        <TurningMonth date={date} today={today} onSelect={onSelectDate} size="sidebar" />
      </div>
    </section>
  )
}

/** A panel on the calendar. Its buttons are in one line with those of the toolbar. */
export function Sidebar({ chosenId, onChoose, ...dates }: ListProps & DateProps) {
  return (
    <aside
      id="sidebar"
      aria-label="Sidebar"
      className="group mt-[calc(var(--safe-top)+7px)] mr-2.5 mb-[7px] ml-[7px] flex w-[219px] shrink-0 flex-col overflow-hidden rounded-[18px] border border-mac-sidebar-line bg-mac-sidebar"
    >
      <div className="flex h-11 shrink-0 items-start px-2.5 pt-1">
        <LayerLink
          to="/settings"
          aria-label="Settings"
          className="flex size-7 items-center justify-center rounded-md"
        >
          <Settings aria-hidden size={18} strokeWidth={1.75} />
        </LayerLink>
      </div>
      <div className="flex h-8 shrink-0 items-center justify-between pr-2.5 pl-[15px] text-[11px]">
        <h2 className="font-semibold text-label-2">Calendars</h2>
        <LayerLink
          to="/calendars"
          aria-label="Edit Calendars"
          className="flex h-6 items-center rounded-md px-1.5 text-label-2 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        >
          Edit
        </LayerLink>
      </div>
      <CalendarList chosenId={chosenId} onChoose={onChoose} />
      <MiniMonth {...dates} />
    </aside>
  )
}
