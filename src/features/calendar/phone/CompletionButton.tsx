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
      <TaskCircle isCompleted={isCompleted} size={20} />
    </button>
  )
}
