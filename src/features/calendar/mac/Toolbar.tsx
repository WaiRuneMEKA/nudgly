import { ChevronLeft, ChevronRight, PanelLeft, Plus, Search, Settings } from 'lucide-react'
import { getViewTitle, VIEWS, type View } from '../../../../shared/calendarViews'
import type { LocalDate } from '../../../../shared/localTime'
import { LayerLink } from '../../../components/LayerLink'
import { SegmentedControl } from '../../../components/SegmentedControl'
import { TasksLabel } from '../../tasks/TasksLabel'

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
  /** Null while Tasks shows */
  view: View | null
  /** The form for a new item */
  addPath: string
  isSidebarOpen: boolean
  onSelectView: (view: View) => void
}

export function Toolbar({ view, addPath, isSidebarOpen, onSelectView }: ToolbarProps) {
  const isTasks = view === null
  return (
    // The views are in the middle, unless the badges need that room.
    <div
      data-toolbar
      className={`relative z-10 grid h-13 shrink-0 grid-cols-[minmax(max-content,1fr)_auto_minmax(0,1fr)] items-center gap-3 pr-3 ${isSidebarOpen ? 'pl-3' : 'pl-12'}`}
    >
      <div className="flex items-center gap-1.5">
        {!isSidebarOpen && (
          <LayerLink to="/settings" aria-label="Settings" className={ICON_BUTTON}>
            <Settings aria-hidden size={18} strokeWidth={1.75} />
          </LayerLink>
        )}
        <LayerLink
          to={addPath}
          aria-label="Add"
          data-add
          className={`${ICON_BUTTON} bg-control`}
        >
          <Plus aria-hidden size={18} strokeWidth={1.75} />
        </LayerLink>
        <LayerLink
          to="/tasks"
          aria-current={isTasks ? 'page' : undefined}
          onClick={(event) => {
            // It is there already.
            if (isTasks) event.preventDefault()
          }}
          className="flex h-7 shrink-0 rounded-md bg-control p-0.5"
        >
          <span
            className={`flex min-w-14 items-center justify-center rounded-[5px] px-2.5 ${isTasks ? 'bg-control-selected font-semibold' : ''}`}
          >
            <TasksLabel place="after" />
          </span>
        </LayerLink>
      </div>
      <SegmentedControl
        label="View"
        options={LABELS}
        selected={isTasks ? null : NAMES[view]}
        onSelect={(label) => {
          const next = VIEWS.find((name) => NAMES[name] === label)
          if (next) onSelectView(next)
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
