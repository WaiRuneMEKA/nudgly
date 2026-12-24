import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useLocation } from 'react-router'
import { getHistoryKey } from './browserTransition'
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
  const { key } = useLocation()
  const latest = useRef(options)
  /** Of the address that is on the screen. The browser already has the next one before React shows it. */
  const shownKey = useRef(key)
  const current = useRef(target)
  /** The position of the current part when it was last looked up */
  const currentPosition = useRef<number | undefined>(undefined)
  const hasStarted = useRef(false)
  /** Of the address that scrolling has led to, until it is on the screen */
  const ownKey = useRef<string | null>(null)

  useLayoutEffect(() => {
    latest.current = options
  })

  useLayoutEffect(() => {
    if (key !== shownKey.current) {
      const isOwn = key === ownKey.current
      shownKey.current = key
      ownKey.current = null
      if (isOwn) return
    }
    const element = scroller.current
    const side = axis === 'x' ? 'left' : 'top'
    const distance = target - current.current
    const { getPosition } = latest.current
    current.current = target
    currentPosition.current = getPosition(target)
    const isSmooth = hasStarted.current && !prefersReducedMotion()
    hasStarted.current = true
    const position = (axis === 'x' ? element?.scrollLeft : element?.scrollTop) ?? 0
    // Scrolling in the other direction would stop.
    if (Math.abs(position - currentPosition.current) < 1) return
    // From far away, only the end of the way shows.
    if (isSmooth && Math.abs(distance) > 1) {
      element?.scrollTo({ [side]: getPosition(target - Math.sign(distance)), behavior: 'instant' })
    }
    element?.scrollTo({
      [side]: currentPosition.current,
      behavior: isSmooth ? 'smooth' : 'instant',
    })
  }, [scroller, axis, target, request, key])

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
      // The address is about something else meanwhile: what is open on top, or a page that React has
      // not shown yet. Tries again later, in case this page stays.
      if (element.closest('[inert]') || getHistoryKey() !== shownKey.current) {
        waitToSettle()
        return
      }
      if (latest.current.onSettle(current.current)) ownKey.current = getHistoryKey()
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
