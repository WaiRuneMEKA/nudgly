import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { getWeekIndex, VISIBLE_WEEKS } from '../../../../shared/weekGrid'

/** How many frames FullCalendar may take to show an item that it has drawn */
const FOCUS_FRAMES = 10

interface Row {
  element: HTMLElement
  week: number
}
const getRows = (scroller: HTMLElement): Row[] =>
  [...scroller.querySelectorAll<HTMLElement>('[role=row]')].flatMap((element) => {
    const date = element.querySelector('[data-date]')?.getAttribute('data-date')
    return date == null ? [] : [{ element, week: getWeekIndex(date) }]
  })

/** The rows of which nothing is cut off, and the others */
function splitRows(scroller: HTMLElement) {
  const top = (scroller.scrollTop / scroller.clientHeight) * VISIBLE_WEEKS
  // Browsers round to whole pixels.
  const isInSight = ({ week }: Row) => week > top - 0.05 && week + 1 < top + VISIBLE_WEEKS + 0.05
  const rows = getRows(scroller)
  return { inSight: rows.filter(isInSight), others: rows.filter((row) => !isInSight(row)) }
}

let frame = 0
/** Takes the weeks out of sight away from screen readers, when the scrolling is over. */
export function markRows(scroller: HTMLElement) {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    const { inSight, others } = splitRows(scroller)
    // An attribute without a style, as Safari would take a moment to change one.
    for (const { element } of inSight) element.removeAttribute('aria-hidden')
    for (const { element } of others) {
      if (element.contains(document.activeElement)) element.removeAttribute('aria-hidden')
      else element.setAttribute('aria-hidden', 'true')
    }
  })
}

const FOCUSABLE = '[role=button], button'

/**
 * Of the many drawn weeks of a month, the keyboard and screen readers only find those in sight. The weeks
 * above and below are there for the scrolling.
 */
export function useMonthRows(
  scroller: RefObject<HTMLElement | null>,
  first: number,
  rowHeight: number,
  isEnabled: boolean,
) {
  const isReady = isEnabled && rowHeight > 0
  useEffect(() => {
    if (isReady && scroller.current) markRows(scroller.current)
  }, [scroller, isReady, first])

  // Tab. The other rows are only taken out of its way for the moment, so that this costs nothing before.
  useEffect(() => {
    const element = scroller.current
    if (!isReady || !element) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.metaKey || event.ctrlKey) return
      const { inSight, others } = splitRows(element)
      if (others.some((row) => row.element.contains(document.activeElement))) {
        // The item with the focus was scrolled away. It goes on with those in sight.
        const next = inSight.flatMap((row) => [
          ...row.element.querySelectorAll<HTMLElement>(FOCUSABLE),
        ])
        const button = event.shiftKey ? next.at(-1) : next[0]
        if (button) {
          event.preventDefault()
          button.focus({ preventScroll: true })
          return
        }
      }
      for (const row of others) row.element.inert = true
      window.setTimeout(() => {
        for (const row of others) row.element.inert = false
      })
    }
    window.addEventListener('keydown', handleKey, true)
    return () => {
      window.removeEventListener('keydown', handleKey, true)
    }
  }, [scroller, isReady])

  // Other drawn weeks have new elements. The item that had the focus gets it back.
  const focused = useRef<{ element: Element; entry: string; week: number } | null>(null)
  useEffect(() => {
    const element = scroller.current
    if (!isReady || !element) return
    const handleFocus = ({ target }: FocusEvent) => {
      focused.current = null
      if (!(target instanceof Element)) return
      const entry = target.closest('[role=button]')?.querySelector('[data-entry]')
      const date = target.closest('[role=row]')?.querySelector('[data-date]')
      const [id, day] = [entry?.getAttribute('data-entry'), date?.getAttribute('data-date')]
      if (id != null && day != null) {
        focused.current = { element: target, entry: id, week: getWeekIndex(day) }
      }
    }
    // A press takes the focus away, also where nothing gets it.
    const forget = () => {
      if (!element.contains(document.activeElement)) focused.current = null
    }
    window.addEventListener('focusin', handleFocus)
    window.addEventListener('mouseup', forget)
    return () => {
      window.removeEventListener('focusin', handleFocus)
      window.removeEventListener('mouseup', forget)
    }
  }, [scroller, isReady])
  useLayoutEffect(() => {
    let request = 0
    let frames = 0
    const restore = () => {
      const last = focused.current
      const element = scroller.current
      if (!last || !element || last.element.isConnected) return
      if (document.activeElement?.matches('body, [data-layer]') !== true) return
      const row = getRows(element).find(({ week }) => week === last.week)
      if (!row) return
      const entry = row.element.querySelector(`[data-entry="${last.entry}"]`)
      const button = entry?.closest<HTMLElement>('[role=button]')
      const isCircle = last.element.matches('[role=checkbox]')
      const next = isCircle ? button?.querySelector<HTMLElement>('[role=checkbox]') : button
      next?.focus({ preventScroll: true })
      // It is hidden until it has its place.
      if (document.activeElement !== next && ++frames < FOCUS_FRAMES) {
        request = requestAnimationFrame(restore)
      }
    }
    restore()
    return () => {
      cancelAnimationFrame(request)
    }
  }, [scroller, first])
}
