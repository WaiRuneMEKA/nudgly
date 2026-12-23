import type { LucideIcon } from 'lucide-react'

interface Props {
  icon: LucideIcon
  label: string
}

/** Icon button of the iPhone top bar. Disabled until the feature behind it exists. */
export function IconButton({ icon: Icon, label }: Props) {
  return (
    <button
      type="button"
      disabled
      aria-label={label}
      className="flex size-11 items-center justify-center text-accent"
    >
      <Icon aria-hidden size={24} strokeWidth={1.75} />
    </button>
  )
}
