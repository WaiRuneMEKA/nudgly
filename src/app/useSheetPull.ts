import { useLayoutEffect, useRef, type RefObject } from 'react'
import { getVelocity, isDismissed, type TouchPoint } from '../../shared/motionCurves'
import { pullSheet, type SheetPull } from './layerMotion'

/** How far a finger moves before it is clear what it does */
const START_DISTANCE = 6
/** When a sheet that should have closed is still there, it goes back up. */
const CLOSE_LIMIT_MS = 1000

/** Whether everything under the finger is at its top, so that the finger moves the sheet. */
function isAtTop(target: Element, sheet: Element): boolean {
  for (let element: Element | null = target; element && element !== sheet;) {
    if (element.scrollTop > 0 && getComputedStyle(element).overflowY !== 'visible') return false
    element = element.parentElement
  }
  return true
}

interface Options {
  sheet: RefObject<HTMLElement | null>
  isEnabled: boolean
  /** Returns whether the sheet closes. */
  onDismiss: () => boolean
}

/** Pulling a sheet down closes it, from its top bar or from content that cannot scroll up further. */
export function useSheetPull({ sheet, isEnabled, onDismiss }: Options) {
  const latest = useRef(onDismiss)
  useLayoutEffect(() => {
    latest.current = onDismiss
  })

  useLayoutEffect(() => {
    const element = sheet.current
    if (!element || !isEnabled) return
    let start: { x: number; y: number } | null = null
    let pull: SheetPull | null = null
    let points: TouchPoint[] = []
    let timer: number | undefined

    const stop = () => {
      start = null
      pull = null
      points = []
    }
    const handleStart = (event: TouchEvent) => {
      const touch = event.touches[0]
      const { target } = event
      if (pull) return
      start =
        event.touches.length === 1 &&
        touch &&
        target instanceof Element &&
        // The wheel turns, and text can be selected.
        !target.closest('[data-wheel]') &&
        isAtTop(target, element)
          ? { x: touch.clientX, y: touch.clientY }
          : null
    }
    const handleMove = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!start || !touch) return
      const x = touch.clientX - start.x
      const y = touch.clientY - start.y
      if (!pull) {
        if (Math.hypot(x, y) < START_DISTANCE) {
          // Otherwise iOS starts to scroll, and then keeps the finger.
          if (y > Math.abs(x) && event.cancelable) event.preventDefault()
          return
        }
        if (y <= Math.abs(x) || !event.cancelable) {
          stop()
          return
        }
        window.clearTimeout(timer)
        pull = pullSheet(element)
        start = { x: touch.clientX, y: touch.clientY }
      }
      event.preventDefault()
      points.push({ position: touch.clientY, ms: event.timeStamp })
      pull.move(touch.clientY - start.y)
    }
    const handleEnd = (event: TouchEvent) => {
      const current = pull
      const last = points.at(-1)
      if (current && start && last) {
        const velocity = getVelocity(points, event.timeStamp)
        const offset = last.position - start.y
        const closes =
          event.type === 'touchend' &&
          isDismissed(offset, velocity, element.offsetHeight) &&
          latest.current()
        if (closes) {
          element.dataset.velocity = String(velocity)
          timer = window.setTimeout(current.cancel, CLOSE_LIMIT_MS)
          released = current
        } else current.cancel()
      }
      stop()
    }
    let released: SheetPull | null = null

    element.addEventListener('touchstart', handleStart, { passive: true })
    element.addEventListener('touchmove', handleMove, { passive: false })
    element.addEventListener('touchend', handleEnd)
    element.addEventListener('touchcancel', handleEnd)
    return () => {
      window.clearTimeout(timer)
      const last = released ?? pull
      last?.release()
      element.removeEventListener('touchstart', handleStart)
      element.removeEventListener('touchmove', handleMove)
      element.removeEventListener('touchend', handleEnd)
      element.removeEventListener('touchcancel', handleEnd)
    }
  }, [sheet, isEnabled])
}
