import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import { addDays, type LocalDate } from '../../../../shared/localTime'
import { getMonthIndex } from '../../../../shared/monthGrid'
import {
  DRAWN_WEEKS,
  getDrawnWeeks,
  getMainMonth,
  getMonthTop,
  getWeekDate,
  moveDrawnWeeks,
  VISIBLE_WEEKS,
} from '../../../../shared/weekGrid'
import { prefersReducedMotion } from '../../../lib/motion'
import { isMousePressed, whenReleased } from './useDragCancel'

/**
 * How long nothing may move before the scrolling counts as finished. With scrollend, which knows about
 * fingers that rest on a trackpad, this is only for the case that it does not come.
 */
const SETTLE_MS = 'onscrollend' in window ? 1000 : 150
/** The notches of a mouse wheel come one after the other, and each is a scrolling of its own. */
const WHEEL_MS = 80
/**
 * Drawing other weeks takes a moment, in Safari more than a tenth of a second. Most of it is done this long
 * after the scrolling, when nobody sees it.
 */
const IDLE_MS = 300
/** The part of a week that is enough to go on to the next one, such as with a notch of a mouse wheel */
const MIN_STEP = 0.15
/** From further away, only the end of the way shows. */
const SMOOTH_WEEKS = VISIBLE_WEEKS

/** What can be seen of the long row of weeks */
export interface ShownWeeks {
  /** The one that was the last when this was seen, see useShownDate */
  request: number
  /** The month that takes the most room, see getMonthIndex */
  month: number
  from: LocalDate
  to: LocalDate
  /** False while it still scrolls */
  isSettled: boolean
}

interface Options {
  /** False for a week and a day, which have no such row */
  isEnabled: boolean
  /** A day of the month to go to, whenever the request changes */
  date: LocalDate
  request: number
  /** While an item is dragged, the same weeks stay drawn, and the scrolling ends with them. */
  isFrozen: boolean
  onShow: (weeks: ShownWeeks) => void
}

/**
 * After useDragCancel, which has to know about a press first.
 *
 * The scroller of a month: all weeks of all years lie below each other, each at a place that never
 * changes. Only some of them around the visible ones are drawn. The top is a week, see getWeekIndex.
 */
export function useMonthScroll(scroller: RefObject<HTMLElement | null>, options: Options) {
  const { isEnabled, date, request, isFrozen } = options
  const [rowHeight, setRowHeight] = useState(0)
  const [first, setFirst] = useState(() => getDrawnWeeks(getMonthTop(getMonthIndex(date))))
  const [, setDropCount] = useState(0)
  const latest = useRef({ ...options, first, rowHeight })
  const top = useRef(getMonthTop(getMonthIndex(date)))
  /** The first of the weeks that are drawn next, which takes some frames */
  const nextFirst = useRef(first)
  /** Where the code scrolls to. What lies on the way is not worth telling. */
  const target = useRef<number | null>(null)
  const shownMonth = useRef<number | null>(null)
  /** Where the scrolling has ended last */
  const rest = useRef(getMonthTop(getMonthIndex(date)))

  useLayoutEffect(() => {
    latest.current = { ...options, first, rowHeight }
  })

  /** Tells what can be seen now. */
  const tell = useCallback((isSettled: boolean) => {
    const month = getMainMonth(top.current)
    shownMonth.current = month
    const from = getWeekDate(Math.floor(top.current))
    const last = getWeekDate(Math.ceil(top.current) + VISIBLE_WEEKS - 1)
    const { onShow, request } = latest.current
    onShow({ request, month, from, to: addDays(last, 6), isSettled })
  }, [])

  // The height of the window
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element || !isEnabled) return
    const update = () => {
      if (element.clientHeight > 0) setRowHeight(element.clientHeight / VISIBLE_WEEKS)
    }
    update()
    const observer = new ResizeObserver(() => {
      flushSync(update)
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [scroller, isEnabled])
  // The same week stays at the top.
  useLayoutEffect(() => {
    if (rowHeight === 0) return
    scroller.current?.scrollTo({ top: top.current * rowHeight, behavior: 'instant' })
  }, [scroller, rowHeight])

  const isReady = isEnabled && rowHeight > 0
  const hasStarted = useRef(false)
  // Another view was there. The month that comes back has a new scroller, and no way to go.
  useLayoutEffect(() => {
    if (!isReady) hasStarted.current = false
  }, [isReady])
  useLayoutEffect(() => {
    const element = scroller.current
    if (!isReady || !element) return
    let isOver = false
    // A key can come just before a press.
    whenReleased(() => {
      if (isOver) return
      const { date, rowHeight } = latest.current
      const next = getMonthTop(getMonthIndex(date))
      const distance = next - top.current
      const isSmooth = hasStarted.current && !prefersReducedMotion()
      hasStarted.current = true
      if (Math.abs(distance) * rowHeight < 1 || !isSmooth) {
        top.current = next
        target.current = null
        element.scrollTo({ top: next * rowHeight, behavior: 'instant' })
        rest.current = next
        tell(true)
        return
      }
      target.current = next
      if (Math.abs(distance) > SMOOTH_WEEKS) {
        const near = next - Math.sign(distance) * 2
        element.scrollTo({ top: near * rowHeight, behavior: 'instant' })
      }
      element.scrollTo({ top: next * rowHeight, behavior: 'smooth' })
    })
    return () => {
      isOver = true
    }
  }, [scroller, isReady, request, tell])

  useEffect(() => {
    const element = scroller.current
    if (!isReady || !element) return
    let isOver = false
    let timer: number | undefined
    let lastWheel = -Infinity
    /** Not only when it tells about a scrolling, as Safari can leave out the last step. */
    const readTop = () => {
      const { rowHeight } = latest.current
      const position = element.scrollTop / rowHeight
      const near = Math.round(position)
      // Browsers round to whole pixels.
      top.current = Math.abs(position - near) * rowHeight < 1 ? near : position
    }
    /** The week to stop at. Browsers can do this with styles, but not while other weeks are drawn. */
    const getStop = () => {
      if (target.current !== null) return target.current
      const way = top.current - rest.current
      if (Math.abs(way) >= 1 || Math.abs(way) < MIN_STEP) return Math.round(top.current)
      return way > 0 ? Math.ceil(top.current) : Math.floor(top.current)
    }
    /**
     * Where it was when it was last sent to its week. After a press has stopped a scrolling, Safari can ignore
     * every smooth one to the same place.
     */
    let startedFrom: number | null = null
    let idleTimer: number | undefined
    const keepDrawn = () => {
      window.clearTimeout(idleTimer)
    }
    const drawNow = (next: number) => {
      nextFirst.current = next
      if (next === latest.current.first) return
      flushSync(() => {
        setFirst(next)
      })
    }
    /** Other weeks do not come between a key and what it does. */
    const handleKey = () => {
      if (isMousePressed()) return
      keepDrawn()
      drawNow(nextFirst.current)
    }
    /**
     * Until the button is let go of, the drawn weeks stay as they are, and nothing scrolls by itself. A
     * click and a drag need the element and the places from where they have started.
     */
    const handlePress = () => {
      if (!isMousePressed()) return
      keepDrawn()
      window.clearTimeout(timer)
      // Instead of the weeks that are being drawn, as those would replace what is below the mouse
      const hasDropped = nextFirst.current !== latest.current.first
      nextFirst.current = latest.current.first
      setFirst(nextFirst.current)
      target.current = null
      element.scrollTo({ top: element.scrollTop, behavior: 'instant' })
      whenReleased(() => {
        if (isOver) return
        // FullCalendar keeps what it was given for a drawing that never came, until it is drawn again. No
        // drag starts before that.
        if (hasDropped) setDropCount((count) => count + 1)
        window.clearTimeout(timer)
        // It can be the first click of two.
        timer = window.setTimeout(settle, IDLE_MS)
      })
    }
    /** The visible weeks go to the middle of the drawn ones, for the next way in either direction. */
    const center = () => {
      // What has the focus would lose it.
      if (latest.current.isFrozen || isMousePressed()) return
      if (element.contains(document.activeElement)) return
      nextFirst.current = getDrawnWeeks(top.current)
      setFirst(nextFirst.current)
    }
    const settle = () => {
      window.clearTimeout(timer)
      if (isMousePressed()) return
      readTop()
      const stop = getStop()
      const { rowHeight } = latest.current
      if (Math.abs(stop - top.current) * rowHeight >= 1) {
        target.current = stop
        const isInstant = prefersReducedMotion() || startedFrom === top.current
        startedFrom = top.current
        element.scrollTo({ top: stop * rowHeight, behavior: isInstant ? 'instant' : 'smooth' })
        // Until it moves, and then until it is there or something stops it
        timer = window.setTimeout(settle, IDLE_MS)
        return
      }
      startedFrom = null
      target.current = null
      rest.current = stop
      tell(true)
      keepDrawn()
      idleTimer = window.setTimeout(center, IDLE_MS)
    }
    const handleScroll = () => {
      keepDrawn()
      startedFrom = null
      const { first, rowHeight, isFrozen } = latest.current
      readTop()
      if (isFrozen || isMousePressed()) {
        const limit = Math.min(Math.max(top.current, first), first + DRAWN_WEEKS - VISIBLE_WEEKS)
        if (limit !== top.current) element.scrollTop = limit * rowHeight
        top.current = limit
      } else {
        const next = moveDrawnWeeks(nextFirst.current, top.current)
        const isDrawn = top.current >= first && top.current + VISIBLE_WEEKS <= first + DRAWN_WEEKS
        if (!isDrawn) {
          // In the same frame as the scrolling, or there would be nothing for a moment.
          drawNow(next)
        } else if (next !== nextFirst.current) {
          // The scrolling goes on meanwhile.
          nextFirst.current = next
          startTransition(() => {
            setFirst(next)
          })
        }
      }
      if (target.current === null && getMainMonth(top.current) !== shownMonth.current) tell(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(settle, SETTLE_MS)
    }
    const handleWheel = () => {
      target.current = null
      lastWheel = performance.now()
    }
    const handleScrollEnd = () => {
      window.clearTimeout(timer)
      const wait = lastWheel + WHEEL_MS - performance.now()
      if (wait > 0) timer = window.setTimeout(settle, wait)
      else settle()
    }
    element.addEventListener('scroll', handleScroll, { passive: true })
    element.addEventListener('wheel', handleWheel, { passive: true })
    element.addEventListener('scrollend', handleScrollEnd)
    window.addEventListener('mousedown', handlePress, true)
    window.addEventListener('keydown', handleKey, true)
    return () => {
      isOver = true
      window.clearTimeout(timer)
      keepDrawn()
      window.removeEventListener('mousedown', handlePress, true)
      window.removeEventListener('keydown', handleKey, true)
      element.removeEventListener('scroll', handleScroll)
      element.removeEventListener('wheel', handleWheel)
      element.removeEventListener('scrollend', handleScrollEnd)
    }
  }, [scroller, isReady, tell])

  // What was scrolled while an item was dragged
  useEffect(() => {
    if (isFrozen) return
    // The next item can be held already.
    whenReleased(() => {
      if (latest.current.isFrozen) return
      nextFirst.current = moveDrawnWeeks(nextFirst.current, top.current)
      setFirst(nextFirst.current)
    })
  }, [isFrozen])

  return { first, rowHeight, tell }
}
