import { ArrowUpDown, Check, ChevronRight } from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { SPRING_MS } from '../../../shared/motionCurves'
import {
  getTaskCourses,
  GROUPINGS,
  isDefaultPreferences,
  isFilterActive,
  NO_FILTER,
  SORTINGS,
  type TaskFilter,
} from '../../../shared/taskList'
import { MenuPanel } from '../../components/MenuPanel'
import { Reveal } from '../../components/Reveal'
import { useCalendarData } from '../../data/calendarData'
import { prefersReducedMotion } from '../../lib/motion'
import { CalendarDot } from '../items/CalendarDot'
import { DIRECTION_NAMES, getPriorityName, GROUP_NAMES, SORT_NAMES } from './taskLabels'
import { changeTaskPreferences, resetTaskPreferences } from './taskPreferences'
import type { TaskListState } from './useTaskList'

/** A row of the menu. On a Mac it is as low as those of other menus there. */
const ROW_HEIGHT = 'h-11 group-data-[size=compact]/menu:h-7'
const SMALL_TEXT = 'text-[13px] group-data-[size=compact]/menu:text-[11px]'

/** The high one first, as in the list */
const PRIORITY_CHOICES = [3, 2, 1, 0]

interface ChoiceProps {
  label: string
  isChecked: boolean
  onSelect: () => void
  /** Several of them can be chosen. */
  isMultiple?: boolean
  mark?: ReactNode
}

function Choice({ label, isChecked, onSelect, isMultiple = false, mark }: ChoiceProps) {
  return (
    <button
      type="button"
      role={isMultiple ? 'menuitemcheckbox' : 'menuitemradio'}
      aria-checked={isChecked}
      tabIndex={-1}
      onClick={onSelect}
      className={`press-row flex w-full items-center gap-1.5 pr-4 pl-2 text-left ${ROW_HEIGHT}`}
    >
      <Check
        aria-hidden
        size={17}
        strokeWidth={2.5}
        className={`shrink-0 ${isChecked ? '' : 'invisible'}`}
      />
      <span className="min-w-0 flex-1 truncate leading-[30px]">{label}</span>
      {mark}
    </button>
  )
}

function Action(props: { label: string; isDisabled: boolean; onSelect: () => void }) {
  const { label, isDisabled, onSelect } = props
  return (
    <button
      type="button"
      role="menuitem"
      // It keeps the focus when it has done its work.
      aria-disabled={isDisabled}
      tabIndex={-1}
      onClick={() => {
        if (!isDisabled) onSelect()
      }}
      className={`flex w-full items-center pr-4 pl-[31px] text-left ${ROW_HEIGHT} ${isDisabled ? 'text-label-3' : 'press-row text-accent'}`}
    >
      {label}
    </button>
  )
}

/** Choices that belong together, with a line above them */
function ChoiceGroup(props: { label: string; showsLabel?: boolean; children: ReactNode }) {
  const { label, showsLabel = false, children } = props
  return (
    <div role="group" aria-label={label} className="hairline-t">
      {showsLabel && (
        <p aria-hidden className={`pt-2 pl-[31px] leading-[18px] text-label-2 ${SMALL_TEXT}`}>
          {label}
        </p>
      )}
      {children}
    </div>
  )
}

interface SectionProps {
  label: string
  /** What is chosen in it */
  value: string
  isOpen: boolean
  onToggle: () => void
  children: ReactNode
}

/** A row of the menu that unfolds in its place. */
function Section({ label, value, isOpen, onToggle, children }: SectionProps) {
  const root = useRef<HTMLLIElement>(null)
  // It has its full height only when it has opened. As much as fits comes into sight.
  useEffect(() => {
    if (!isOpen) return
    const timer = window.setTimeout(() => {
      const panel = root.current?.parentElement
      if (!root.current || !panel) return
      const own = root.current.getBoundingClientRect()
      const visible = panel.getBoundingClientRect()
      const top = Math.min(own.bottom - visible.bottom, own.top - visible.top)
      if (top > 0) panel.scrollBy({ top, behavior: prefersReducedMotion() ? 'instant' : 'smooth' })
    }, SPRING_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [isOpen])
  return (
    <li ref={root} role="none">
      <button
        type="button"
        role="menuitem"
        aria-label={`${label}: ${value}`}
        aria-expanded={isOpen}
        tabIndex={-1}
        onClick={onToggle}
        className="press-row flex w-full items-center gap-1.5 py-1.5 pr-4 pl-2 text-left group-data-[size=compact]/menu:py-1"
      >
        <ChevronRight
          aria-hidden
          size={17}
          strokeWidth={2.5}
          className={`shrink-0 transition-transform duration-300 ease-spring ${isOpen ? 'rotate-90' : ''}`}
        />
        <span className="min-w-0 flex-1">
          <span className="block leading-[22px] group-data-[size=compact]/menu:leading-[18px]">
            {label}
          </span>
          <span
            className={`block truncate leading-[20px] text-label-2 group-data-[size=compact]/menu:leading-[18px] ${SMALL_TEXT}`}
          >
            {value}
          </span>
        </span>
      </button>
      <Reveal isOpen={isOpen}>{children}</Reveal>
    </li>
  )
}

const toggleIn = <Value,>(list: readonly Value[], value: Value) =>
  list.includes(value) ? list.filter((other) => other !== value) : [...list, value]

function FilterChoices({ tasks }: { tasks: TaskListState }) {
  const { filter } = tasks
  const { calendars, courses } = useFilterChoices(tasks)
  const change = (part: Partial<TaskFilter>) => {
    changeTaskPreferences({ filter: { ...filter, ...part } })
  }
  return (
    <>
      {calendars.length > 0 && (
        <ChoiceGroup label="Calendar" showsLabel>
          {calendars.map(({ id, name, color }) => (
            <Choice
              key={id}
              label={name}
              isChecked={filter.categories.includes(id)}
              onSelect={() => {
                change({ categories: toggleIn(filter.categories, id) })
              }}
              isMultiple
              mark={<CalendarDot color={color} />}
            />
          ))}
        </ChoiceGroup>
      )}
      {courses.length > 0 && (
        <ChoiceGroup label="Course" showsLabel>
          {courses.map(({ key, name }) => (
            <Choice
              key={key}
              label={name}
              isChecked={filter.courses.includes(key)}
              onSelect={() => {
                change({ courses: toggleIn(filter.courses, key) })
              }}
              isMultiple
            />
          ))}
        </ChoiceGroup>
      )}
      <ChoiceGroup label="Priority" showsLabel>
        {PRIORITY_CHOICES.map((priority) => (
          <Choice
            key={priority}
            label={getPriorityName(priority)}
            isChecked={filter.priorities.includes(priority)}
            onSelect={() => {
              change({ priorities: toggleIn(filter.priorities, priority) })
            }}
            isMultiple
          />
        ))}
      </ChoiceGroup>
      <div className="hairline-t">
        <Action
          label="Clear Filter"
          isDisabled={!isFilterActive(filter)}
          onSelect={() => {
            changeTaskPreferences({ filter: NO_FILTER })
          }}
        />
      </div>
    </>
  )
}

/** What can be chosen, and always what is chosen already, so that it can be taken back. */
function useFilterChoices({ name, filter, preferences }: TaskListState) {
  const { allItems, categories } = useCalendarData()
  const withTasks = useMemo(
    () => new Set(allItems.filter(({ kind }) => kind === 'task').map((item) => item.category_id)),
    [allItems],
  )
  const showsEvents = preferences.showsEvents && name === 'To Do'
  const calendars = categories.filter(
    ({ id, kind, archived_at, is_visible }) =>
      filter.categories.includes(id) ||
      (kind === 'task' ? archived_at === null || withTasks.has(id) : showsEvents && is_visible),
  )
  const all = getTaskCourses(allItems)
  // "No Course" alone is no choice.
  const courses = all.some(({ key }) => key !== '') || filter.courses.length > 0 ? all : []
  return { calendars, courses }
}

/** "Off", the only name, or how many there are */
function useFilterValue(tasks: TaskListState): string {
  const { filter } = tasks
  const { calendars, courses } = useFilterChoices(tasks)
  const names = [
    ...calendars.filter(({ id }) => filter.categories.includes(id)).map(({ name }) => name),
    ...courses.filter(({ key }) => filter.courses.includes(key)).map(({ name }) => name),
    ...filter.priorities.map(getPriorityName),
  ]
  return names.length > 1 ? `${names.length} Selected` : (names[0] ?? 'Off')
}

type SectionName = 'sort' | 'group' | 'filter'

/** The button for how the list is sorted, grouped and filtered, and its menu. */
export function TaskMenu({ tasks, size }: { tasks: TaskListState; size: 'touch' | 'compact' }) {
  const { name, preferences, filter } = tasks
  const { sortBy, groupBy, isReversed, showsEvents } = preferences
  const [isOpen, setIsOpen] = useState(false)
  const [section, setSection] = useState<SectionName | null>(null)
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLUListElement>(null)
  const filterValue = useFilterValue(tasks)
  const isToDo = name === 'To Do'
  const isFiltered = isFilterActive(filter)

  const getItems = () => [
    ...(menu.current?.querySelectorAll<HTMLElement>(
      '[role^=menuitem]:not([data-ghost], [data-ghost] *)',
    ) ?? []),
  ]
  const close = () => {
    setIsOpen(false)
    button.current?.focus({ preventScroll: true })
  }
  const toggleSection = (which: SectionName) => {
    setSection(section === which ? null : which)
  }

  useEffect(() => {
    if (isOpen) menu.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  }, [isOpen])
  // A choice of the filter can go away when it is taken back. Its section takes over the focus.
  useEffect(() => {
    if (!isOpen || menu.current?.contains(document.activeElement)) return
    if (document.activeElement !== null && document.activeElement !== document.body) return
    menu.current
      ?.querySelector<HTMLElement>('[aria-expanded=true]')
      ?.focus({ preventScroll: true })
  })

  const handleKey = (event: KeyboardEvent) => {
    const items = getItems()
    const { activeElement } = document
    const index = items.findIndex((item) => item === activeElement)
    const next = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key]
    if (next !== undefined) {
      event.preventDefault()
      items[next]?.focus()
      return
    }
    const header = activeElement?.closest('li')?.querySelector<HTMLElement>('[aria-expanded]')
    const isUnfolded = header?.ariaExpanded === 'true'
    if (event.key === 'ArrowRight') {
      if (header === activeElement && !isUnfolded) header?.click()
    } else if (event.key === 'ArrowLeft') {
      if (!header || !isUnfolded) return
      header.focus()
      header.click()
    } else if (event.key === 'Enter') {
      if (event.repeat) event.preventDefault()
    } else if (event.key === 'Escape') {
      // Only the menu closes, and nothing else that knows this key.
      event.stopPropagation()
      close()
    } else if (event.key === 'Tab') {
      setIsOpen(false)
    }
  }

  const isTouch = size === 'touch'
  const iconSize = isTouch ? (isFiltered ? 19 : 25) : 16
  const label = isToDo ? 'Sort and filter' : 'Filter'
  return (
    <div
      data-size={size}
      // While the menu is open, the mouse never takes the focus out of it, or its keys would do nothing.
      // Safari does not focus a button that is clicked.
      onMouseDown={(event) => {
        if (!isOpen) return
        event.preventDefault()
        const { target } = event
        if (!(target instanceof Element)) return
        target.closest<HTMLElement>('[role^=menuitem]')?.focus({ preventScroll: true })
      }}
      className="group/menu relative"
    >
      <button
        ref={button}
        type="button"
        aria-label={isFiltered ? `${label}, filter on` : label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        onClick={() => {
          if (isOpen) {
            close()
            return
          }
          // There is only one in the menu of what is completed.
          setSection(isToDo ? null : 'filter')
          setIsOpen(true)
        }}
        className={`flex items-center justify-center ${isTouch ? 'size-11 text-accent' : 'size-7'} ${isOpen ? 'relative z-40' : ''}`}
      >
        <span
          className={`flex items-center justify-center transition-opacity duration-200 ${isTouch ? 'size-[31px] rounded-full' : 'size-full rounded-md'} ${isFiltered ? 'bg-accent text-on-accent' : isTouch ? '' : 'bg-control'} ${isOpen ? 'opacity-30' : ''}`}
        >
          <ArrowUpDown
            aria-hidden
            size={iconSize}
            strokeWidth={isFiltered || !isTouch ? 2 : 1.5}
          />
        </span>
      </button>
      {/* A tap beside the menu only closes it, and does not complete the task that is there. */}
      {isOpen && <div aria-hidden onClick={close} className="fixed inset-0 z-30" />}
      {isOpen && (
        <MenuPanel
          ref={menu}
          id={id}
          aria-label={label}
          onKeyDown={handleKey}
          size={size}
          className={`overflow-x-hidden overflow-y-auto overscroll-contain ${isTouch ? 'max-h-[calc(100cqh-var(--bar-top)-52px-var(--safe-bottom))] w-[min(250px,calc(100vw-70px))]' : 'max-h-[calc(100svh-var(--safe-top)-var(--safe-bottom)-104px)] w-[230px]'}`}
        >
          {isToDo && (
            <Section
              label="Sort By"
              value={`${SORT_NAMES[sortBy]}, ${DIRECTION_NAMES[sortBy][isReversed ? 1 : 0]}`}
              isOpen={section === 'sort'}
              onToggle={() => {
                toggleSection('sort')
              }}
            >
              <ChoiceGroup label="Sort By">
                {SORTINGS.map((sorting) => (
                  <Choice
                    key={sorting}
                    label={SORT_NAMES[sorting]}
                    isChecked={sorting === sortBy}
                    onSelect={() => {
                      if (sorting === sortBy) return
                      changeTaskPreferences({ sortBy: sorting, isReversed: false })
                    }}
                  />
                ))}
              </ChoiceGroup>
              <ChoiceGroup label="Order">
                {DIRECTION_NAMES[sortBy].map((direction, index) => (
                  <Choice
                    key={index}
                    label={direction}
                    isChecked={isReversed === (index === 1)}
                    onSelect={() => {
                      changeTaskPreferences({ isReversed: index === 1 })
                    }}
                  />
                ))}
              </ChoiceGroup>
            </Section>
          )}
          {isToDo && (
            <Section
              label="Group By"
              value={GROUP_NAMES[groupBy]}
              isOpen={section === 'group'}
              onToggle={() => {
                toggleSection('group')
              }}
            >
              <ChoiceGroup label="Group By">
                {GROUPINGS.map((grouping) => (
                  <Choice
                    key={grouping}
                    label={GROUP_NAMES[grouping]}
                    isChecked={grouping === groupBy}
                    onSelect={() => {
                      changeTaskPreferences({ groupBy: grouping })
                    }}
                  />
                ))}
              </ChoiceGroup>
            </Section>
          )}
          <Section
            label="Filter"
            value={filterValue}
            isOpen={section === 'filter'}
            onToggle={() => {
              toggleSection('filter')
            }}
          >
            <FilterChoices tasks={tasks} />
          </Section>
          {isToDo && (
            <li role="none" className="before:block before:h-2 before:bg-pressed">
              <Choice
                label="Show Upcoming Events"
                isChecked={showsEvents}
                onSelect={() => {
                  changeTaskPreferences({ showsEvents: !showsEvents })
                }}
                isMultiple
              />
            </li>
          )}
          {isToDo && (
            <li role="none">
              <Action
                label="Reset"
                isDisabled={isDefaultPreferences({ ...preferences, filter })}
                onSelect={resetTaskPreferences}
              />
            </li>
          )}
        </MenuPanel>
      )}
    </div>
  )
}
