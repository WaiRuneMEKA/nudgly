import { ChevronLeft, Plus } from 'lucide-react'
import { useRef, type RefObject } from 'react'
import { Link } from 'react-router'
import { NEW_TASK_PATH } from '../../../shared/newItemTimes'
import { useBelow, useLayer } from '../../app/layers'
import { useIsLandscape, useLayout } from '../../app/useLayout'
import { IconButton } from '../../components/IconButton'
import { SegmentedControl } from '../../components/SegmentedControl'
import { openKeyboard } from '../../lib/openKeyboard'
import { Notices } from '../calendar/phone/PhoneShell'
import { MacTasks } from './MacTasks'
import { TaskList } from './TaskList'
import { TaskMenu } from './TaskMenu'
import { TASK_LISTS, useTaskList, type TaskListState } from './useTaskList'

interface Props {
  tasks: TaskListState
  /** What scrolls */
  main: RefObject<HTMLElement | null>
}

/** All tasks as a page of a phone, on top of the calendar page that it was opened from. */
function PhoneTasks({ tasks, main }: Props) {
  const { close } = useLayer()
  const below = useBelow()
  const isLandscape = useIsLandscape()
  const lists = (
    <SegmentedControl
      label="Show"
      options={TASK_LISTS}
      selected={tasks.name}
      onSelect={tasks.select}
      size="touch"
    />
  )
  return (
    // The menu needs the height of the page, which is less than the window above the update bar.
    <div className="flex h-full flex-col bg-bg [container-type:size]">
      <header className="hairline-b relative z-10 shrink-0 bg-bar pt-bar-top pr-safe-right pl-safe-left">
        <div className="flex h-11 items-center pr-1.5">
          <Link
            to={below ?? '/'}
            onClick={(event) => {
              // Goes back to the page that is still there.
              if (below === undefined) return
              event.preventDefault()
              close()
            }}
            className="press -ml-0.5 flex h-11 items-center pr-3 text-accent"
          >
            <ChevronLeft aria-hidden size={33} strokeWidth={1.9} />
            Calendar
          </Link>
          {isLandscape && <div className="mx-auto w-full max-w-xs px-3">{lists}</div>}
          <div className="ml-auto flex gap-[11px]">
            <TaskMenu tasks={tasks} size="touch" />
            <IconButton
              icon={Plus}
              label="Add task"
              size={27}
              to={NEW_TASK_PATH}
              onClick={openKeyboard}
            />
          </div>
        </div>
        {/* There is no room for a large title on a phone on its side. */}
        <div className={isLandscape ? 'sr-only' : 'px-5 pt-1 pb-1.5'}>
          <h1 className="text-[34px] leading-[41px] font-bold tracking-[-0.4px]">Tasks</h1>
          {!isLandscape && <div className="max-w-sm">{lists}</div>}
        </div>
      </header>
      <main
        ref={main}
        className="min-h-0 flex-1 overflow-y-auto pr-safe-right pb-safe-bottom pl-safe-left"
      >
        <TaskList tasks={tasks} size="touch" />
      </main>
      {/* A message keeps away from the bottom edge. Without one, the list goes on until there. */}
      <div className="shrink-0 bg-bar pr-safe-right pl-safe-left has-[[role=status]_p]:hairline-t has-[[role=status]_p]:pb-safe-bottom [&_.hairline-b]:border-b-0">
        <Notices />
      </div>
    </div>
  )
}

/** The list stays as it is when the window changes between the two layouts. */
export function TasksPage() {
  const layout = useLayout()
  const main = useRef<HTMLElement>(null)
  const tasks = useTaskList(main)
  return layout === 'mac' ? (
    <MacTasks tasks={tasks} main={main} />
  ) : (
    <PhoneTasks tasks={tasks} main={main} />
  )
}
