import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  ARROW_SIZE,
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

/** The list of Tasks, where rows come and go while an item is open */
const findTaskList = () => document.querySelector('[data-layout="mac"] [data-task-list]')

/** Beside a row, there is always room for the popover: at worst it covers the end of the row. */
function leaveRoom({ width, ...box }: Box, popoverWidth: number, right: number): Box {
  return { ...box, width: Math.min(width, right - popoverWidth - ARROW_SIZE - box.left) }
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
  /** In Tasks, a new item has no row and belongs to the button that adds it. */
  isNew: boolean,
): PopoverPlace | null {
  const [place, setPlace] = useState<PopoverPlace | null>(null)
  const isPlaced = place !== null
  /** Where its row was last */
  const lastRow = useRef<Box | null>(null)
  // Beside a day it lies in the panel. It looks for its place again when it comes back.
  if (!isEnabled && isPlaced) setPlace(null)

  useLayoutEffect(() => {
    const element = popover.current
    if (!element || !isEnabled) return
    let mayWait = !isPlaced
    const update = () => {
      const frame = element.offsetParent?.getBoundingClientRect()
      if (!frame) return
      const list = findTaskList()
      const isAdded = isNew && list !== null
      const width = element.offsetWidth
      let anchor: Box | null = null
      if (isAdded) {
        anchor = document.querySelector('[data-layout="mac"] [data-add]')?.getBoundingClientRect() ?? null
      } else if (entryId !== null) anchor = findAnchor(entryId, date)
      if (list && anchor && !isAdded) {
        anchor = leaveRoom(anchor, width, frame.right - MARGIN)
        lastRow.current = anchor
      }
      if (!anchor && mayWait) return
      // It stays where it is when its row leaves the list.
      const hasLeft = list !== null && anchor === null
      if (hasLeft) anchor = lastRow.current
      const next = placePopover(
        anchor && {
          left: anchor.left - frame.left,
          top: anchor.top - frame.top,
          width: anchor.width,
          height: anchor.height,
        },
        { width, height: element.offsetHeight },
        {
          left: MARGIN,
          top: MARGIN,
          width: frame.width - 2 * MARGIN,
          height: frame.height - 2 * MARGIN,
        },
        isAdded,
      )
      // Another row can be there now.
      if (hasLeft) next.arrowSide = null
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
    let animationFrame = 0
    /** The rows of Tasks move to their places, which changes nothing that can be observed. */
    const follow = () => {
      cancelAnimationFrame(animationFrame)
      update()
      if (findTaskList()?.getAnimations({ subtree: true }).length) {
        animationFrame = requestAnimationFrame(follow)
      }
    }
    // The calendar draws its items a moment after they change.
    const changes = new MutationObserver(follow)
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
      cancelAnimationFrame(animationFrame)
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [popover, entryId, date, isEnabled, isNew, isPlaced])
  return place
}
