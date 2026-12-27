import { useLayoutEffect, useRef, type RefObject } from 'react'
import { FADE, prefersReducedMotion, startScene } from './motion'

interface Place {
  /** In its host */
  top: number
  /** The section that it moves with, or the list itself */
  host: HTMLElement
}

function readPlaces(list: HTMLElement): Map<HTMLElement, Place> {
  const elements = [...list.querySelectorAll<HTMLElement>('li, section')].filter(
    (element) => !element.closest('[data-ghost]'),
  )
  return new Map(
    elements.map((element) => {
      const section = element.parentElement?.closest('section')
      const host = section && list.contains(section) ? section : list
      return [element, { top: element.offsetTop, host }]
    }),
  )
}

/** How far it still is from its place, when a scene before has not ended. */
const getShift = (element: HTMLElement) =>
  element.getAnimations().length > 0
    ? new DOMMatrix(getComputedStyle(element).transform).m42
    : 0

/**
 * Moves the rows of a list to their new places when others come or go. They can lie in sections, which
 * then move as a whole. The list and the sections have to be positioned. A list in another scope, such as
 * another day, starts from new.
 */
export function useRowMotion(list: RefObject<HTMLElement | null>, scope: string, rows: unknown) {
  const last = useRef<{ scope: string; places: Map<HTMLElement, Place> } | null>(null)
  useLayoutEffect(() => {
    if (!list.current) return
    const places = readPlaces(list.current)
    const before = last.current
    last.current = { scope, places }
    if (before?.scope !== scope) return

    const added = [...places].filter(
      // What comes with its section fades in with it.
      ([element, { host }]) =>
        !before.places.has(element) && (host === list.current || before.places.has(host)),
    )
    const removed = [...before.places].filter(
      ([element, { host }]) => !element.isConnected && host.isConnected,
    )
    if (added.length + removed.length === 0) return
    const moves = [...places].flatMap(([element, { top }]) => {
      const previous = before.places.get(element)
      const move = previous ? previous.top + getShift(element) - top : 0
      return move === 0 ? [] : [{ element, move }]
    })
    const scene = startScene('rows')
    // Everything is measured before the first change. What cannot be seen on its way does not move.
    const isSeen = (element: HTMLElement, move = 0) => {
      const { top, bottom } = element.getBoundingClientRect()
      return bottom + Math.max(0, move) > 0 && top + Math.min(0, move) < window.innerHeight
    }
    const seenAdded = added.filter(([element]) => isSeen(element))
    const seenMoves = moves.filter(({ element, move }) => isSeen(element, move))

    for (const [element] of seenAdded) {
      scene.animate(element, [{ opacity: 0 }, { opacity: 1 }], FADE)
    }
    for (const [element, { top, host }] of removed) {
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
    for (const { element, move } of seenMoves) {
      scene.animate(element, [
        { transform: `translateY(${move}px)` },
        { transform: 'translateY(0)' },
      ])
    }
  }, [list, scope, rows])
}
