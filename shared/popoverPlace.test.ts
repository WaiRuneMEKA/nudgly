import { expect, test } from 'vitest'
import { ARROW_SIZE, getVisiblePart, placePopover } from './popoverPlace.ts'

const BOUNDS = { left: 8, top: 8, width: 1424, height: 884 }
const SIZE = { width: 300, height: 260 }
const at = (left: number, top: number, width = 160, height = 16) => ({ left, top, width, height })

test('beside the anchor, where there is room', () => {
  const right = placePopover(at(400, 400), SIZE, BOUNDS)
  expect(right).toMatchObject({ left: 560 + ARROW_SIZE, arrowSide: 'left' })
  expect(right.top + right.arrow).toBe(408)
  const left = placePopover(at(1270, 400), SIZE, BOUNDS)
  expect(left).toMatchObject({ left: 1270 - ARROW_SIZE - 300, arrowSide: 'right' })
})

test('above or below a wide anchor', () => {
  const below = placePopover(at(20, 100, 1400), SIZE, BOUNDS)
  expect(below).toMatchObject({ top: 116 + ARROW_SIZE, arrowSide: 'top' })
  expect(below.left + below.arrow).toBe(720)
  const above = placePopover(at(20, 800, 1400), SIZE, BOUNDS)
  expect(above).toMatchObject({ top: 800 - ARROW_SIZE - 260, arrowSide: 'bottom' })
})

test('below a button of a toolbar, when there is room', () => {
  const button = at(240, 12, 28, 28)
  const below = placePopover(button, SIZE, BOUNDS, true)
  expect(below).toMatchObject({ top: 40 + ARROW_SIZE, arrowSide: 'top' })
  expect(below.left + below.arrow).toBe(254)
  const tall = placePopover(button, { width: 300, height: 860 }, BOUNDS, true)
  expect(tall).toMatchObject({ left: 268 + ARROW_SIZE, arrowSide: 'left' })
})

test('never leaves the window', () => {
  for (const left of [-50, 8, 300, 700, 1100, 1300, 1430]) {
    for (const top of [-50, 8, 200, 500, 880, 950]) {
      const place = placePopover(at(left, top), SIZE, BOUNDS)
      expect(place.left).toBeGreaterThanOrEqual(8)
      expect(place.left + SIZE.width).toBeLessThanOrEqual(1432)
      expect(place.top).toBeGreaterThanOrEqual(8)
      expect(place.top + SIZE.height).toBeLessThanOrEqual(892)
      if (place.arrowSide) expect(place.arrow).toBeGreaterThan(0)
    }
  }
})

test('in the middle without an anchor, or without room', () => {
  const middle = { left: 570, top: 320, arrowSide: null }
  expect(placePopover(null, SIZE, BOUNDS)).toMatchObject(middle)
  expect(placePopover(at(10, 100, 1400, 700), SIZE, BOUNDS)).toMatchObject(middle)
  expect(placePopover(null, { width: 300, height: 2000 }, BOUNDS).top).toBe(8)
})

test('the part that can be seen', () => {
  expect(getVisiblePart(at(0, 90, 100, 60), at(10, 100, 500, 500))).toEqual(at(10, 100, 90, 50))
  expect(getVisiblePart(at(0, 0, 10, 10), at(10, 100, 500, 500))).toBeNull()
})
