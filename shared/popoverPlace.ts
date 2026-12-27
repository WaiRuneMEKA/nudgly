export interface Box {
  left: number
  top: number
  width: number
  height: number
}

export interface PopoverPlace {
  left: number
  top: number
  /** The side of the popover that has the arrow, or null when nothing can be pointed at */
  arrowSide: 'left' | 'right' | 'top' | 'bottom' | null
  /** The middle of the arrow, from the left or the top of the popover */
  arrow: number
}

/** Between the popover and what it points at, where the arrow is */
export const ARROW_SIZE = 10
/** The arrow must not touch the round corners. */
const ARROW_INSET = 22

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))

/**
 * Where a popover goes: beside the anchor, on the right when there is room, otherwise above or below it.
 * A button of a toolbar wants it below. All of it stays inside the bounds. Without an anchor it lies in
 * the middle.
 */
export function placePopover(
  anchor: Box | null,
  size: { width: number; height: number },
  bounds: Box,
  isBelowBetter = false,
): PopoverPlace {
  const right = bounds.left + bounds.width
  const bottom = bounds.top + bounds.height
  const fitLeft = (left: number) => clamp(left, bounds.left, Math.max(bounds.left, right - size.width))
  const fitTop = (top: number) => clamp(top, bounds.top, Math.max(bounds.top, bottom - size.height))
  const middle = {
    left: fitLeft(bounds.left + (bounds.width - size.width) / 2),
    top: fitTop(bounds.top + (bounds.height - size.height) / 2),
    arrowSide: null,
    arrow: 0,
  }
  if (!anchor) return middle

  const centerX = clamp(anchor.left + anchor.width / 2, bounds.left, right)
  const centerY = clamp(anchor.top + anchor.height / 2, bounds.top, bottom)
  const getArrow = (center: number, start: number, length: number) =>
    clamp(center - start, ARROW_INSET, Math.max(ARROW_INSET, length - ARROW_INSET))

  const afterAnchor = anchor.left + anchor.width + ARROW_SIZE
  const beforeAnchor = anchor.left - ARROW_SIZE - size.width
  const isRight = afterAnchor + size.width <= right
  const below = anchor.top + anchor.height + ARROW_SIZE
  const isBelow = below + size.height <= bottom
  if ((isRight || beforeAnchor >= bounds.left) && !(isBelowBetter && isBelow)) {
    // Closer to the top than to the middle, so that it can grow down.
    const top = fitTop(centerY - Math.min(size.height / 2, 110))
    return {
      left: isRight ? afterAnchor : beforeAnchor,
      top,
      arrowSide: isRight ? 'left' : 'right',
      arrow: getArrow(centerY, top, size.height),
    }
  }

  const above = anchor.top - ARROW_SIZE - size.height
  if (!isBelow && above < bounds.top) return middle
  const left = fitLeft(centerX - size.width / 2)
  return {
    left,
    top: isBelow ? below : above,
    arrowSide: isBelow ? 'top' : 'bottom',
    arrow: getArrow(centerX, left, size.width),
  }
}

/** The part of a box that can be seen in another one, or null. */
export function getVisiblePart(box: Box, frame: Box): Box | null {
  const left = Math.max(box.left, frame.left)
  const top = Math.max(box.top, frame.top)
  const width = Math.min(box.left + box.width, frame.left + frame.width) - left
  const height = Math.min(box.top + box.height, frame.top + frame.height) - top
  return width > 0 && height > 0 ? { left, top, width, height } : null
}
