import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { prefersReducedMotion, startScene, type Scene } from '../lib/motion'

interface Props {
  isOpen: boolean
  children: ReactNode
}

/** Content that opens below a row, and pushes down what follows. */
export function Reveal({ isOpen, children }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLElement | null>(null)
  const shown = useRef(isOpen)
  const scene = useRef<Scene | null>(null)

  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const removed = content.current
    content.current = element.querySelector(':scope > :not([data-ghost])')
    if (shown.current === isOpen) return
    shown.current = isOpen
    if (prefersReducedMotion()) return

    // It can turn around halfway.
    const current = element.getAnimations().length > 0 ? element.offsetHeight : null
    scene.current?.finish()
    const next = startScene()
    scene.current = next
    if (!isOpen && removed) next.addGhost(element, removed)
    const height = element.offsetHeight
    next.setStyle(element, 'overflow', 'hidden')
    next.animate(element, [
      { height: `${current ?? (isOpen ? 0 : height)}px` },
      { height: `${isOpen ? height : 0}px` },
    ])
  }, [isOpen])

  return <div ref={root}>{isOpen && <div className="flow-root">{children}</div>}</div>
}
