import { useLayoutEffect, useRef, type RefObject } from 'react'
import { FADE, prefersReducedMotion, startScene } from './motion'

/**
 * Moves the rows of a list to their new places when others come or go. A list in another scope, such
 * as another day, starts from new.
 */
export function useRowMotion(list: RefObject<HTMLElement | null>, scope: string, rows: unknown) {
  const last = useRef<{ scope: string; tops: Map<HTMLElement, number> } | null>(null)
  useLayoutEffect(() => {
    const host = list.current
    if (!host) return
    const elements = [...host.querySelectorAll<HTMLElement>('li:not([data-ghost])')]
    const tops = new Map(elements.map((element) => [element, element.offsetTop]))
    const before = last.current
    last.current = { scope, tops }
    if (before?.scope !== scope) return

    const added = elements.filter((element) => !before.tops.has(element))
    const removed = [...before.tops].filter(([element]) => !element.isConnected)
    if (added.length + removed.length === 0) return
    const scene = startScene('rows')
    for (const element of added) scene.animate(element, [{ opacity: 0 }, { opacity: 1 }], FADE)
    for (const [element, top] of removed) {
      scene.addGhost(host, element)
      for (const [name, value] of [
        ['position', 'absolute'],
        ['inset', `${top}px 0 auto`],
      ] as const) {
        element.style.setProperty(name, value)
      }
      scene.animate(element, [{ opacity: 1 }, { opacity: 0 }], FADE)
    }
    if (prefersReducedMotion()) return
    for (const [element, top] of tops) {
      const move = (before.tops.get(element) ?? top) - top
      if (move !== 0) {
        scene.animate(element, [
          { transform: `translateY(${move}px)` },
          { transform: 'translateY(0)' },
        ])
      }
    }
  }, [list, scope, rows])
}
