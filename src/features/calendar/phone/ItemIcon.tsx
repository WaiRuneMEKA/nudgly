import { CalendarDays, Check } from 'lucide-react'

/** The round icon of an all-day event, in the color of its calendar. */
export function AllDayIcon({ size }: { size: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-(--item-bar) text-bg"
      style={{ width: size, height: size }}
    >
      <CalendarDays size={size * 0.62} strokeWidth={2.4} />
    </span>
  )
}

/** The circle in front of a task. Open tasks have a ring in the color of the calendar. */
export function TaskCircle({ isCompleted, size }: { isCompleted: boolean; size: number }) {
  return isCompleted ? (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-(--item-bar) text-bg"
      style={{ width: size, height: size }}
    >
      <Check size={size * 0.65} strokeWidth={3.5} />
    </span>
  ) : (
    <span
      aria-hidden
      className="shrink-0 rounded-full border-(--item-bar)"
      style={{
        width: size,
        height: size,
        borderWidth: Math.max(1.5, size / 13),
      }}
    />
  )
}
