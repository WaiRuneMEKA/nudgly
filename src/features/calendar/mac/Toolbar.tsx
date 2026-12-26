import { ChevronLeft, ChevronRight, PanelLeft, Plus, Search, Settings } from 'lucide-react'
import { Link } from 'react-router'
import { getViewTitle, VIEWS, type View } from '../../../../shared/calendarViews'
import type { LocalDate } from '../../../../shared/localTime'
import { LayerLink } from '../../../components/LayerLink'
import { SegmentedControl } from '../../../components/SegmentedControl'
import { getNewItemPath } from '../paths'

const NAMES = {
  day: 'Day',
  week: 'Week',
  month: 'Month',
  year: 'Year',
} as const
const LABELS = VIEWS.map((view) => NAMES[view])
const ICON_BUTTON = 'flex size-7 shrink-0 items-center justify-center rounded-md'

/** Stays the same button when the sidebar opens, so that it keeps the focus. */
export function SidebarButton({ isOpen, onToggle }: { isOpen: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-label="Sidebar"
      aria-expanded={isOpen}
      aria-controls={isOpen ? 'sidebar' : undefined}
      onClick={onToggle}
      className={`absolute top-[calc(var(--safe-top)+12px)] z-20 ${ICON_BUTTON} ${isOpen ? 'left-[calc(var(--safe-left)+191px)]' : 'left-[calc(var(--safe-left)+12px)]'}`}
    >
      <PanelLeft aria-hidden size={18} strokeWidth={1.75} />
    </button>
  )
}

interface ToolbarProps {
  view: View
  date: LocalDate
  isSidebarOpen: boolean
  onSelectView: (view: View) => void
}

export function Toolbar({ view, date, isSidebarOpen, onSelectView }: ToolbarProps) {
  return (
    <div
      className={`relative z-10 grid h-13 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 pr-3 ${isSidebarOpen ? 'pl-3' : 'pl-12'}`}
    >
      <div className="flex items-center gap-1.5">
        {!isSidebarOpen && (
          <LayerLink to="/settings" aria-label="Settings" className={ICON_BUTTON}>
            <Settings aria-hidden size={18} strokeWidth={1.75} />
          </LayerLink>
        )}
        <LayerLink
          to={getNewItemPath(date)}
          aria-label="Add"
          className={`${ICON_BUTTON} bg-control`}
        >
          <Plus aria-hidden size={18} strokeWidth={1.75} />
        </LayerLink>
        <Link to="/tasks" className="flex h-7 items-center rounded-md bg-control px-3">
          Tasks
        </Link>
      </div>
      <SegmentedControl
        label="View"
        options={LABELS}
        selected={NAMES[view]}
        onSelect={(label) => {
          onSelectView(VIEWS.find((name) => NAMES[name] === label) ?? view)
        }}
        size="compact"
      />
      <LayerLink
        to="/search"
        aria-label="Search"
        className={`${ICON_BUTTON} justify-self-end bg-control`}
      >
        <Search aria-hidden size={16} strokeWidth={2} />
      </LayerLink>
    </div>
  )
}

interface TitleProps {
  view: View
  date: LocalDate
  onStep: (step: 1 | -1) => void
  onToday: () => void
}

/** What the calendar shows, and the way to the next and the previous part. */
export function TitleBar({ view, date, onStep, onToday }: TitleProps) {
  const { strong, rest } = getViewTitle(view, date)
  return (
    <div className="relative z-10 flex h-13 shrink-0 items-center justify-between gap-3 pr-3 pl-3.5">
      <h1 className="min-w-0 truncate text-[30px] leading-9">
        {strong !== '' && <span className="font-bold">{strong}</span>}
        {strong !== '' && ' '}
        {rest}
      </h1>
      <div className="flex shrink-0 gap-1.5">
        <button
          type="button"
          aria-label={`Previous ${view}`}
          onClick={() => {
            onStep(-1)
          }}
          className={`${ICON_BUTTON} bg-control`}
        >
          <ChevronLeft aria-hidden size={16} strokeWidth={2} />
        </button>
        <button type="button" onClick={onToday} className="h-7 rounded-md bg-control px-3.5">
          Today
        </button>
        <button
          type="button"
          aria-label={`Next ${view}`}
          onClick={() => {
            onStep(1)
          }}
          className={`${ICON_BUTTON} bg-control`}
        >
          <ChevronRight aria-hidden size={16} strokeWidth={2} />
        </button>
      </div>
    </div>
  )
}
