import { useEffect, useRef, type ReactNode } from 'react'
import { isComposing } from '../../lib/composition'

interface Props {
  onCancel: () => void
  children?: ReactNode
}

/**
 * An item on a Mac while the files that show it are not there. The calendar tells when they cannot be
 * loaded, and Escape still leads back.
 */
export function WaitingItem({ onCancel, children }: Props) {
  const latest = useRef(onCancel)
  useEffect(() => {
    latest.current = onCancel
  })
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isComposing(event)) return
      if (document.querySelector('dialog[open]:not([data-ghost])')) return
      event.preventDefault()
      latest.current()
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('keydown', handleKey)
    }
  }, [])
  return <div className="pointer-events-auto">{children}</div>
}
