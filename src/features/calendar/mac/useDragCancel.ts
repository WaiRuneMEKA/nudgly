import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

let isPressed = false
/** While the button of the mouse is down in the calendar, keys must not change what is below it. */
export const isMousePressed = () => isPressed

/** FullCalendar drops an item some frames after the button was let go of. */
let isDragging = false
let waiting: (() => void)[] = []
/**
 * Does it now, or after the button is let go of and the item is dropped. FullCalendar remembers the places of the days and the
 * item when the button goes down, long before something is dragged. Nothing may move away from there.
 */
export function whenReleased(action: () => void) {
  if (isPressed || isDragging || waiting.length > 0) waiting.push(action)
  else action()
}
function catchUp() {
  // After the click, which comes right after this
  window.setTimeout(() => {
    if (isPressed || isDragging) return
    const actions = waiting
    waiting = []
    for (const action of actions) action()
  })
}
/** From the start of a drag until its drop is done */
export function setDragging(now: boolean) {
  isDragging = now
  if (!now) catchUp()
}
function release() {
  if (!isPressed) return
  isPressed = false
  catchUp()
}

/** The value, but while the button is down the one from before. */
export function useWhenReleased<T>(value: T): T {
  const [shown, setShown] = useState(value)
  const latest = useRef(value)
  useLayoutEffect(() => {
    latest.current = value
    whenReleased(() => {
      setShown(latest.current)
    })
  }, [value])
  return shown
}

/** What ends a press without the button */
const RELEASES = ['contextmenu', 'blur', 'visibilitychange', 'pointercancel', 'dragend'] as const

/**
 * Escape takes back what is being dragged. FullCalendar cannot do that itself, but it lets go of
 * everything that is dropped outside, so this ends the drag far away.
 */
export function useDragCancel(element: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let isCancelled = false
    /** Whether the calendar has scrolled below the mouse */
    let hasScrolled = false
    const handlePress = (event: MouseEvent) => {
      isCancelled = false
      hasScrolled = false
      // The items in the list of a busy day are outside of the calendar.
      isPressed =
        event.button === 0 &&
        // The menu of a Mac, which hides when the button is let go of
        !event.ctrlKey &&
        event.target instanceof Element &&
        (element.current?.contains(event.target) === true ||
          event.target.closest('[role=dialog]') !== null)
    }
    const handleScroll = () => {
      hasScrolled = true
    }
    const handleUp = ({ clientX, clientY }: MouseEvent) => {
      if (isPressed && hasScrolled) {
        // FullCalendar notices a scrolling one step late. This tells it which day is there now.
        const here = { bubbles: true, clientX, clientY, buttons: 1 }
        document.dispatchEvent(new MouseEvent('mousemove', here))
      }
      release()
    }
    const handleKey = (event: KeyboardEvent) => {
      if (!isPressed || event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      isCancelled = true
      const outside = { bubbles: true, clientX: -10_000, clientY: -10_000 }
      document.dispatchEvent(new MouseEvent('mousemove', outside))
      document.dispatchEvent(new MouseEvent('mouseup', outside))
    }
    const handleClick = (event: MouseEvent) => {
      if (!isCancelled) return
      // The button is let go of later, which must not open what is there.
      isCancelled = false
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const handleEnd = ({ type, target }: Event) => {
      // Fields lose the focus too.
      if (type !== 'blur' || target === window) release()
    }
    const handleMove = ({ buttons }: MouseEvent) => {
      if (buttons === 0) release()
    }
    window.addEventListener('mousedown', handlePress, true)
    // The button can also be let go of where this page does not notice.
    window.addEventListener('mousemove', handleMove, true)
    for (const type of RELEASES) window.addEventListener(type, handleEnd, true)
    window.addEventListener('mouseup', handleUp, true)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('keydown', handleKey, true)
    window.addEventListener('click', handleClick, true)
    return () => {
      release()
      window.removeEventListener('mousemove', handleMove, true)
      for (const type of RELEASES) window.removeEventListener(type, handleEnd, true)
      window.removeEventListener('mousedown', handlePress, true)
      window.removeEventListener('mouseup', handleUp, true)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('keydown', handleKey, true)
      window.removeEventListener('click', handleClick, true)
    }
  }, [element])
}
