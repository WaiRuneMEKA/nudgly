import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { prefersReducedMotion } from './motion'

/** How long nothing may move before the scrolling counts as finished. iOS 18 has no scrollend event. */
const SETTLE_MS = 150

interface Options {
  scroller: RefObject<HTMLElement | null>
  axis: 'x' | 'y'
  /** The index of the part at a scroll position, and the other way round. */
  getIndex: (position: number) => number
  getPosition: (index: number) => number
  /** The part that the address asks for. */
  target: number
  /** Changes with every navigation, also one to the same address. */
  request: string
  /** Changes when positions can change, for example with the width of the window. */
  layout?: unknown
  /** The user has scrolled to a part. Returns whether that changed the address. */
  onSettle: (index: number) => boolean
}

/**
 * Connects a long scroller, whose parts have known positions, with the address: a navigation scrolls
 * to the target, and scrolling reports the part that it ends at. Returns the part that shows now.
 */
export function useScrollIndex(options: Options): number {
  const { scroller, axis, target, request, layout } = options
  const [index, setIndex] = useState(target)
  const latest = useRef(options)
  const current = useRef(target)
  /** The position of the current part when it was last looked up */
  const currentPosition = useRef<number | undefined>(undefined)
  const hasStarted = useRef(false)
  const isOwnNavigation = useRef(false)

  useLayoutEffect(() => {
    latest.current = options
  })

  useLayoutEffect(() => {
    if (isOwnNavigation.current) {
      isOwnNavigation.current = false
      return
    }
    const isNear = Math.abs(target - current.current) <= 1
    current.current = target
    currentPosition.current = latest.current.getPosition(target)
    scroller.current?.scrollTo({
      [axis === 'x' ? 'left' : 'top']: currentPosition.current,
      behavior: hasStarted.current && isNear && !prefersReducedMotion() ? 'smooth' : 'instant',
    })
    hasStarted.current = true
  }, [scroller, axis, target, request])

  useLayoutEffect(() => {
    const position = latest.current.getPosition(current.current)
    if (position === currentPosition.current) return
    currentPosition.current = position
    scroller.current?.scrollTo({
      [axis === 'x' ? 'left' : 'top']: position,
      behavior: 'instant',
    })
  }, [scroller, axis, layout])

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    let timer: number | undefined
    let position = axis === 'x' ? element.scrollLeft : element.scrollTop
    let isTouched = false

    const settle = () => {
      timer = undefined
      if (isTouched) return
      // Something opened on top meanwhile, and the address is about that. Tries again later.
      if (element.closest('[inert]')) {
        waitToSettle()
        return
      }
      isOwnNavigation.current = true
      isOwnNavigation.current = latest.current.onSettle(current.current)
    }
    const waitToSettle = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(settle, SETTLE_MS)
    }
    const handleScroll = () => {
      const next = axis === 'x' ? element.scrollLeft : element.scrollTop
      // The other axis moved.
      if (next === position) return
      position = next
      current.current = latest.current.getIndex(next)
      currentPosition.current = latest.current.getPosition(current.current)
      setIndex(current.current)
      waitToSettle()
    }
    const handleTouch = (event: TouchEvent) => {
      const wasTouched = isTouched
      isTouched = event.touches.length > 0
      if (wasTouched && !isTouched) waitToSettle()
    }

    element.addEventListener('scroll', handleScroll, { passive: true })
    for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) {
      element.addEventListener(type, handleTouch, { passive: true })
    }
    return () => {
      window.clearTimeout(timer)
      element.removeEventListener('scroll', handleScroll)
      for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) {
        element.removeEventListener(type, handleTouch)
      }
    }
  }, [scroller, axis])

  return index
}
