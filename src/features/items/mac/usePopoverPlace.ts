import { useLayoutEffect, useState, type RefObject } from 'react'
import {
  getVisiblePart,
  placePopover,
  type Box,
  type PopoverPlace,
} from '../../../../shared/popoverPlace'
import type { LocalDate } from '../../../../shared/localTime'
import { findEntryElements, getClickedAt } from '../../calendar/mac/openItem'

const MARGIN = 8
/** How long the popover waits for its item to appear in the calendar */
const WAIT_MS = 300

const isSame = (a: PopoverPlace | null, b: PopoverPlace) =>
  a?.left === b.left &&
  a.top === b.top &&
  a.arrow === b.arrow &&
  a.arrowSide === b.arrowSide

function getDistance({ left, top, width, height }: Box, point: { x: number; y: number } | null) {
  if (!point) return 0
  const x = Math.max(left - point.x, 0, point.x - left - width)
  const y = Math.max(top - point.y, 0, point.y - top - height)
  return Math.hypot(x, y)
}

/** What can be seen of an element that lies in something that scrolls, also inside of another one. */
function getShownBox(element: Element): Box {
  let box: Box = element.getBoundingClientRect()
  for (let frame = element.parentElement; frame; frame = frame.parentElement) {
    // A month does not scroll while an item is open.
    const isFrame =
      frame.matches('[data-scroller]') || /auto|scroll/.test(getComputedStyle(frame).overflowY)
    if (!isFrame) continue
    const visible = frame.getBoundingClientRect()
    const { left, width } = box
    const top = Math.min(Math.max(box.top, visible.top), visible.bottom)
    // It points to the edge behind which the item is.
    box = getVisiblePart(box, visible) ?? { left, top, width, height: 0 }
  }
  return box
}

function findAnchor(entryId: string, date: LocalDate | null): Box | null {
  const boxes = findEntryElements(entryId).map(getShownBox)
  const point = getClickedAt()
  const [closest] = boxes.sort((a, b) => getDistance(a, point) - getDistance(b, point))
  if (closest) return closest
  // On a busy day of a month it is behind "more", which is the last line.
  const day =
    date !== null && document.querySelector(`[data-layout="mac"] main [data-date="${date}"]`)
  if (!day) return null
  const { left, bottom, width } = day.getBoundingClientRect()
  return { left, top: bottom - 20, width, height: 16 }
}

/**
 * Keeps a popover beside the item in the calendar, wherever that goes. Null until the first place is
 * known. The element has to lie in a frame of the size of the window.
 */
export function usePopoverPlace(
  popover: RefObject<HTMLElement | null>,
  entryId: string | null,
  date: LocalDate | null,
  isEnabled: boolean,
): PopoverPlace | null {
  const [place, setPlace] = useState<PopoverPlace | null>(null)
  const isPlaced = place !== null
  // Beside a day it lies in the panel. It looks for its place again when it comes back.
  if (!isEnabled && isPlaced) setPlace(null)

  useLayoutEffect(() => {
    const element = popover.current
    if (!element || !isEnabled) return
    let mayWait = !isPlaced
    const update = () => {
      const frame = element.offsetParent?.getBoundingClientRect()
      if (!frame) return
      const anchor = entryId === null ? null : findAnchor(entryId, date)
      if (!anchor && mayWait) return
      const next = placePopover(
        anchor && { ...anchor, left: anchor.left - frame.left, top: anchor.top - frame.top },
        { width: element.offsetWidth, height: element.offsetHeight },
        {
          left: MARGIN,
          top: MARGIN,
          width: frame.width - 2 * MARGIN,
          height: frame.height - 2 * MARGIN,
        },
      )
      setPlace((before) => (isSame(before, next) ? before : next))
    }
    update()
    const timer = window.setTimeout(() => {
      mayWait = false
      update()
    }, WAIT_MS)

    const calendar = document.querySelector('[data-layout="mac"] main')
    const sizes = new ResizeObserver(update)
    sizes.observe(element)
    if (calendar) sizes.observe(calendar)
    // The calendar draws its items a moment after they change.
    const changes = new MutationObserver(update)
    if (calendar) {
      changes.observe(calendar, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['style', 'data-entry'],
      })
    }
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.clearTimeout(timer)
      sizes.disconnect()
      changes.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [popover, entryId, date, isEnabled, isPlaced])
  return place
}
