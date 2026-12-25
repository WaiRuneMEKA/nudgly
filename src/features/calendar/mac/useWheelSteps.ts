import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { moveWheel, WHEEL_AT_REST } from '../../../../shared/wheelSteps'

const LINE_PX = 40

/** One step for each swipe up or down on a trackpad, or for each notch of a mouse wheel. */
export function useWheelSteps(
  element: RefObject<HTMLElement | null>,
  isEnabled: boolean,
  onStep: (step: 1 | -1) => void,
) {
  const latest = useRef(onStep)
  // Before the page is painted, so that no key or swipe meets the last one.
  useLayoutEffect(() => {
    latest.current = onStep
  })
  useEffect(() => {
    const target = element.current
    if (!target || !isEnabled) return
    let wheel = WHEEL_AT_REST
    const handleWheel = (event: WheelEvent) => {
      // A pinch zooms, and a swipe to the side belongs to the browser.
      if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
      event.preventDefault()
      const delta = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : LINE_PX)
      const { state, step } = moveWheel(wheel, {
        delta,
        time: event.timeStamp,
      })
      wheel = state
      // Not while an item is dragged.
      if (step !== 0 && event.buttons === 0) latest.current(step)
    }
    target.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      target.removeEventListener('wheel', handleWheel)
    }
  }, [element, isEnabled])
}
