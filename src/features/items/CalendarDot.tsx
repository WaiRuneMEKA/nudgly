/** The color of a calendar in front of its name. */
export function CalendarDot({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="mr-1.5 size-3 shrink-0 rounded-full shadow-[inset_0_0_0_0.5px_var(--separator)]"
      style={{ backgroundColor: color }}
    />
  )
}
