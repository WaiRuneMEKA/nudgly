import type { Occurrence } from '../../../../shared/recurrence'
import { useCalendarData } from '../../../data/calendarData'
import type { VisibleItem } from '../../../data/visibleItems'
import { getItemStyle } from '../itemStyle'
import { TaskCircle } from './ItemIcon'

/** The circle of a task. A tap completes it, or opens it again. */
export function CompletionButton({
  item,
  occurrence,
  size = 'touch',
  onToggle,
}: {
  item: VisibleItem
  occurrence: Occurrence
  size?: 'touch' | 'compact'
  /** Instead of only changing the task */
  onToggle?: () => void
}) {
  const circleSize = size === 'touch' ? 20 : 16
  const { setCompleted } = useCalendarData()
  const isCompleted = occurrence.completedAt !== null
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={isCompleted}
      aria-label={`Completed: ${item.title}`}
      onClick={() => {
        if (onToggle) onToggle()
        else setCompleted({ itemId: item.id, key: occurrence.key, completed: !isCompleted })
      }}
      style={getItemStyle(item.color)}
      className={`flex shrink-0 items-center justify-center ${size === 'touch' ? '-ml-3 size-11' : '-ml-2 size-8'}`}
    >
      <span className="relative grid">
        <TaskCircle isCompleted={false} size={circleSize} />
        <span
          className={`absolute inset-0 grid transition-[clip-path,opacity] duration-250 ease-out ${isCompleted ? '[clip-path:circle(75%)]' : 'opacity-0 [clip-path:circle(0%)]'}`}
        >
          <TaskCircle isCompleted size={circleSize} />
        </span>
      </span>
    </button>
  )
}
