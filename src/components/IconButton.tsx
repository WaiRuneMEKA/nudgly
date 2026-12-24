import type { LucideIcon } from 'lucide-react'
import { LayerLink } from './LayerLink'

interface Props {
  icon: LucideIcon
  label: string
  size?: number
  /** What it opens. Disabled without it, until the feature behind it exists. */
  to?: string
  onClick?: () => void
}

/** Icon button of the iPhone top bar. */
export function IconButton({ icon: Icon, label, size = 25, to, onClick }: Props) {
  const className = 'press flex size-11 items-center justify-center text-accent'
  const icon = <Icon aria-hidden size={size} strokeWidth={1.5} />
  return to === undefined ? (
    <button type="button" disabled aria-label={label} className={className}>
      {icon}
    </button>
  ) : (
    <LayerLink to={to} aria-label={label} onClick={onClick} className={className}>
      {icon}
    </LayerLink>
  )
}
