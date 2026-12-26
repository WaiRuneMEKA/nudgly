import { useEffect, type RefObject } from 'react'
import { DRAWN_WEEKS, VISIBLE_WEEKS } from '../../../../shared/weekGrid'
import { prefersReducedMotion } from '../../../lib/motion'

const EDGE_PX = 24
const STEP_MS = 500

/** While an item is held at the edge of a month, the weeks behind it come, one after the other. */
export function useEdgeScroll(
  scroller: RefObject<HTMLElement | null>,
  /** The first of the drawn weeks. The others do not come while something is dragged. */
  first: number,
  rowHeight: number,
  isDragging: boolean,
) {
  useEffect(() => {
    if (!isDragging || rowHeight === 0) return
    let pointer: number | null = null
    const handleMove = ({ clientY }: MouseEvent) => {
      pointer = clientY
    }
    const timer = window.setInterval(() => {
      const element = scroller.current
      if (!element || pointer === null) return
      const { top, bottom } = element.getBoundingClientRect()
      let step = 0
      if (pointer >= top && pointer < top + EDGE_PX) step = -1
      if (pointer <= bottom && pointer > bottom - EDGE_PX) step = 1
      const next = Math.round(element.scrollTop / rowHeight) + step
      if (step === 0 || next < first || next + VISIBLE_WEEKS > first + DRAWN_WEEKS) return
      const behavior = prefersReducedMotion() ? 'instant' : 'smooth'
      element.scrollTo({ top: next * rowHeight, behavior })
    }, STEP_MS)
    window.addEventListener('mousemove', handleMove, true)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('mousemove', handleMove, true)
    }
  }, [scroller, first, rowHeight, isDragging])
}
