/**
 * The motion of iOS, measured frame by frame in a recording: a spring that does not bounce, which
 * covers (1 + wt)e^(-wt) of the way at a time t.
 */
const SPRING_SPEED = 17
export const SPRING_MS = 500

/**
 * That spring as a cubic Bézier curve. Not as linear(), because WebKit runs that on the main thread,
 * where it stops while the app is busy. It does the same with every animation of an element when one of
 * them has more than two keyframes and a curve that leaves the range from 0 to 1, even by a little.
 */
export const SPRING_CURVE = [0.28, 0.4, 0.06, 1] as const
export const SPRING_EASING = `cubic-bezier(${SPRING_CURVE.join(', ')})`

/** How much of the way a spring still has after that time. */
export function getSpringRest(ms: number): number {
  const progress = (SPRING_SPEED * ms) / 1000
  return (1 + progress) * Math.exp(-progress)
}

/** A curve that starts as fast as a finger was, in pixels per millisecond. */
export function getReleaseEasing(velocity: number, distance: number, ms: number): string {
  const start = 0.25
  // The slope of the curve is the speed, where 1 is the average one.
  const slope = distance > 0 ? Math.max(0, (velocity * ms) / distance) : 0
  return `cubic-bezier(${start}, ${Math.min(1, start * slope).toFixed(3)}, 0.3, 1)`
}

export interface TouchPoint {
  position: number
  ms: number
}

/** Only the end of a drag counts, so that a finger that has stopped has no speed. */
const VELOCITY_MS = 100

/** The speed of a finger when it left the screen, in pixels per millisecond. */
export function getVelocity(points: readonly TouchPoint[], endMs: number): number {
  const recent = points.filter(({ ms }) => endMs - ms <= VELOCITY_MS)
  const first = recent[0]
  const last = recent.at(-1)
  if (!first || !last || last.ms === first.ms) return 0
  return (last.position - first.position) / (last.ms - first.ms)
}

/** How far a flick would go on */
const FLICK_MS = 300

/** Whether a sheet that was pulled down closes, or goes back up. */
export function isDismissed(offset: number, velocity: number, height: number): boolean {
  return offset > 0 && offset + velocity * FLICK_MS > height / 2
}

/**
 * How far each part of a list has to move, when only some were there before. The others continue the
 * pattern of those next to them, because rows that get higher move further the lower they are.
 */
export function fillShifts(shifts: readonly (number | undefined)[]): number[] {
  const known = shifts.flatMap((shift, index) => (shift === undefined ? [] : { shift, index }))
  return shifts.map((shift, index) => {
    if (shift !== undefined) return shift
    const after = known.findIndex((other) => other.index > index)
    const [a, b] =
      after === -1 ? known.slice(-2) : known.slice(Math.max(0, after - 1), Math.max(2, after + 1))
    if (!a) return 0
    if (!b) return a.shift
    return a.shift + ((b.shift - a.shift) * (index - a.index)) / (b.index - a.index)
  })
}

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

/**
 * The CSS transform, from the top left corner, that shows a box where a part of it covers another
 * place. With its default, that part is the whole box.
 */
export function getCoverTransform(box: Box, target: Box, part = box, isUniform = false): string {
  const x = target.width / part.width
  const y = isUniform ? x : target.height / part.height
  const left = target.left + (box.left - part.left) * x - box.left
  const top = target.top + (box.top - part.top) * y - box.top
  return `translate(${left}px, ${top}px) scale(${x}, ${y})`
}
