import type { TaskCounts } from '../../../shared/taskList'
import { useDueCounts } from './useDueCounts'

const getName = ({ shown, hidden }: TaskCounts) =>
  `Tasks, ${shown} due${hidden > 0 ? `, ${hidden} in hidden calendars` : ''}`

const toText = (count: number) => (count > 99 ? '99+' : String(count))

const BADGE =
  'flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-[5px] text-[12px] leading-none font-semibold text-on-accent tabular-nums'

interface Props {
  /** The side of the text that has room for the badges */
  place: 'before' | 'after'
  className?: string
}

/**
 * "Tasks" with the number of tasks that are overdue or due today, and apart from it that of hidden
 * calendars. The badges never move the text. Before it, they lie in the space that className leaves.
 */
export function TasksLabel({ place, className = '' }: Props) {
  const counts = useDueCounts()
  if (counts === null || counts.shown + counts.hidden === 0) return 'Tasks'
  const { shown, hidden } = counts
  return (
    <>
      <span className="sr-only">{getName(counts)}</span>
      <span aria-hidden className="relative flex items-center">
        {/* As wide as in bold, so that the badges stay in their place. */}
        <span className={place === 'after' ? 'min-w-9' : ''}>Tasks</span>
        <span
          data-badges
          className={`flex gap-0.5 ${place === 'before' ? 'absolute inset-y-0 right-full mr-[5px] w-max flex-wrap content-center justify-end' : 'ml-[5px]'} ${className}`}
        >
          {shown > 0 && <span className={`${BADGE} bg-accent`}>{toText(shown)}</span>}
          {hidden > 0 && <span className={`${BADGE} bg-task-dot`}>{toText(hidden)}</span>}
        </span>
      </span>
    </>
  )
}
