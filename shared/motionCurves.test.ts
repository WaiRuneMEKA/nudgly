import { describe, expect, it } from 'vitest'
import {
  fillShifts,
  getCoverTransform,
  getReleaseEasing,
  getSpringRest,
  getVelocity,
  isDismissed,
  SPRING_CURVE,
  SPRING_MS,
} from './motionCurves.ts'

/** The progress of a cubic Bézier curve at a time from 0 to 1 */
function solve([x1, y1, x2, y2]: readonly number[], time: number): number {
  const at = (a = 0, b = 0, t: number) =>
    3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3
  let [low, high] = [0, 1]
  for (let step = 0; step < 50; step++) {
    const middle = (low + high) / 2
    if (at(x1, x2, middle) < time) low = middle
    else high = middle
  }
  return at(y1, y2, low)
}

describe('the spring', () => {
  const times = Array.from({ length: 101 }, (_, step) => step / 100)

  it('is followed by its curve', () => {
    for (const time of times) {
      const spring = 1 - getSpringRest(time * SPRING_MS)
      expect(Math.abs(solve(SPRING_CURVE, time) - spring)).toBeLessThan(0.025)
    }
  })

  it('does not bounce', () => {
    for (const time of times) expect(solve(SPRING_CURVE, time)).toBeLessThan(1.003)
  })

  it('stays between 0 and 1, or WebKit animates it on the main thread', () => {
    const [, y1, , y2] = SPRING_CURVE
    for (const y of [y1, y2]) {
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(1)
    }
  })
})

describe('letting a sheet go', () => {
  it('goes on as fast as the finger was', () => {
    // Twice the average speed
    expect(getReleaseEasing(2, 300, 300)).toBe('cubic-bezier(0.25, 0.500, 0.3, 1)')
    expect(getReleaseEasing(50, 300, 300)).toBe('cubic-bezier(0.25, 1.000, 0.3, 1)')
    expect(getReleaseEasing(-1, 300, 300)).toBe('cubic-bezier(0.25, 0.000, 0.3, 1)')
    expect(getReleaseEasing(1, 0, 300)).toBe('cubic-bezier(0.25, 0.000, 0.3, 1)')
  })

  it('measures the speed at the end of the drag', () => {
    const points = [
      { position: 0, ms: 0 },
      { position: 400, ms: 200 },
      { position: 410, ms: 260 },
      { position: 430, ms: 300 },
    ]
    expect(getVelocity(points, 300)).toBeCloseTo(0.3)
    // The finger has stopped before it left.
    expect(getVelocity(points, 600)).toBe(0)
    expect(getVelocity([], 0)).toBe(0)
  })

  it('closes past the middle or with a flick', () => {
    expect(isDismissed(300, 0, 800)).toBe(false)
    expect(isDismissed(401, 0, 800)).toBe(true)
    expect(isDismissed(60, 1.5, 800)).toBe(true)
    // Flicked back up
    expect(isDismissed(500, -1, 800)).toBe(false)
    expect(isDismissed(0, 5, 800)).toBe(false)
  })
})

describe('fillShifts', () => {
  it('goes on with the pattern of the rows that are known', () => {
    expect(fillShifts([undefined, 10, undefined, 30, undefined])).toEqual([0, 10, 20, 30, 40])
  })

  it('does what it can with one row or none', () => {
    expect(fillShifts([undefined, 10, undefined])).toEqual([10, 10, 10])
    expect(fillShifts([undefined, undefined])).toEqual([0, 0])
    expect(fillShifts([])).toEqual([])
  })
})

describe('getCoverTransform', () => {
  const box = { left: 0, top: 100, width: 400, height: 600 }
  const target = { left: 200, top: 300, width: 100, height: 60 }

  it('puts a box in the place of another', () => {
    expect(getCoverTransform(box, target)).toBe('translate(200px, 200px) scale(0.25, 0.1)')
  })

  it('zooms until a part covers the place, with the same scale in both directions', () => {
    // The part is 100 to the right of its box and 200 below, which twice the size doubles.
    const part = { left: 100, top: 300, width: 50, height: 30 }
    expect(getCoverTransform(box, target, part, true)).toBe('translate(0px, -200px) scale(2, 2)')
  })
})
