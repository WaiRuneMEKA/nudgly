import { getItemStyle } from '../../calendar/itemStyle'
import { TaskCircle } from '../../calendar/phone/ItemIcon'

/** The circle of a task beside its title. */
export function CircleButton({
  title,
  color,
  isCompleted,
  onChange,
}: {
  title: string
  color: string
  isCompleted: boolean
  onChange: ((isCompleted: boolean) => void) | undefined
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={isCompleted}
      aria-label={title === '' ? 'Completed' : `Completed: ${title}`}
      disabled={!onChange}
      onClick={() => onChange?.(!isCompleted)}
      style={getItemStyle(color)}
      className="-ml-1 flex shrink-0 rounded-full p-1 disabled:opacity-50"
    >
      <TaskCircle isCompleted={isCompleted} size={16} />
    </button>
  )
}
