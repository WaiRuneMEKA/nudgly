import type { Occurrence } from '../../../../shared/recurrence'
import { useCalendarData } from '../../../data/calendarData'
import type { VisibleItem } from '../../../data/visibleItems'
import { getItemStyle } from '../itemStyle'
import { TaskCircle } from './ItemIcon'

/** The circle of a task. A tap completes it, or opens it again. */
export function CompletionButton({
  item,
  occurrence,
}: {
  item: VisibleItem
  occurrence: Occurrence
}) {
  const { setCompleted } = useCalendarData()
  const isCompleted = occurrence.completedAt !== null
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={isCompleted}
      aria-label={`Completed: ${item.title}`}
      onClick={() => {
        setCompleted({
          itemId: item.id,
          key: occurrence.key,
          completed: !isCompleted,
        })
      }}
      style={getItemStyle(item.color)}
      className="-ml-3 flex size-11 shrink-0 items-center justify-center"
    >
      <span className="relative grid">
        <TaskCircle isCompleted={false} size={20} />
        <span
          className={`absolute inset-0 grid transition-[clip-path,opacity] duration-250 ease-out ${isCompleted ? '[clip-path:circle(75%)]' : 'opacity-0 [clip-path:circle(0%)]'}`}
        >
          <TaskCircle isCompleted size={20} />
        </span>
      </span>
    </button>
  )
}
