import { useEffect, type RefObject } from 'react'

let isPressed = false
/** While the button of the mouse is down in the calendar, keys must not change what is below it. */
export const isMousePressed = () => isPressed

/**
 * Escape takes back what is being dragged. FullCalendar cannot do that itself, but it lets go of
 * everything that is dropped outside, so this ends the drag far away.
 */
export function useDragCancel(element: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let isCancelled = false
    const handlePress = (event: MouseEvent) => {
      isCancelled = false
      // The items in the list of a busy day are outside of the calendar.
      isPressed =
        event.button === 0 &&
        // The menu of a Mac, which hides when the button is let go of
        !event.ctrlKey &&
        event.target instanceof Element &&
        (element.current?.contains(event.target) === true ||
          event.target.closest('[role=dialog]') !== null)
    }
    const handleRelease = () => {
      isPressed = false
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
    const handleMove = ({ buttons }: MouseEvent) => {
      if (buttons === 0) handleRelease()
    }
    window.addEventListener('mousedown', handlePress, true)
    // The button can also be let go of where this page does not notice.
    window.addEventListener('mousemove', handleMove, true)
    window.addEventListener('contextmenu', handleRelease, true)
    window.addEventListener('blur', handleRelease)
    document.addEventListener('visibilitychange', handleRelease)
    window.addEventListener('mouseup', handleRelease, true)
    window.addEventListener('keydown', handleKey, true)
    window.addEventListener('click', handleClick, true)
    return () => {
      handleRelease()
      window.removeEventListener('mousemove', handleMove, true)
      window.removeEventListener('contextmenu', handleRelease, true)
      window.removeEventListener('blur', handleRelease)
      document.removeEventListener('visibilitychange', handleRelease)
      window.removeEventListener('mousedown', handlePress, true)
      window.removeEventListener('mouseup', handleRelease, true)
      window.removeEventListener('keydown', handleKey, true)
      window.removeEventListener('click', handleClick, true)
    }
  }, [element])
}
