/** One event of a wheel or trackpad, in pixels along the axis that counts. */
export interface WheelMove {
  delta: number
  /** Milliseconds, such as event.timeStamp */
  time: number
}

export interface WheelState {
  /** How far this swipe went, until it makes a step */
  total: number
  lastTime: number
  /** When this swipe made its step, or null before that */
  steppedAt: number | null
  direction: number
  /** The slowest since the step. The momentum after a swipe only gets slower. */
  slowest: number
}

export const WHEEL_AT_REST: WheelState = {
  total: 0,
  lastTime: -Infinity,
  steppedAt: null,
  direction: 0,
  slowest: Infinity,
}

/** So far makes a step. One notch of a mouse wheel is more. */
const STEP_PX = 30
/** After such a pause, the next event belongs to a new swipe. */
const PAUSE_MS = 150
/** A new swipe during the momentum of the one before comes no sooner than that after its step. */
const MIN_SWIPE_MS = 200
const FASTER_PX = 10

/**
 * Turns the stream of wheel events into steps, one for each swipe. A trackpad goes on sending events
 * for a second after the fingers are gone, and those must not make more steps.
 */
export function moveWheel(
  state: WheelState,
  { delta, time }: WheelMove,
): { state: WheelState; step: -1 | 0 | 1 } {
  if (delta === 0) return { state, step: 0 }
  const direction = Math.sign(delta)
  const speed = Math.abs(delta)
  let swipe = state
  if (time - state.lastTime > PAUSE_MS) swipe = WHEEL_AT_REST
  else if (state.steppedAt !== null) {
    const isNew =
      time - state.steppedAt >= MIN_SWIPE_MS &&
      (direction !== state.direction ||
        speed > Math.max(state.slowest * 2, state.slowest + FASTER_PX))
    if (!isNew) {
      const slowest = Math.min(state.slowest, speed)
      return { state: { ...state, lastTime: time, slowest }, step: 0 }
    }
    swipe = WHEEL_AT_REST
  }

  const total = swipe.total + delta
  const isStep = Math.abs(total) >= STEP_PX
  return {
    state: {
      total,
      lastTime: time,
      steppedAt: isStep ? time : null,
      direction,
      slowest: isStep ? speed : Infinity,
    },
    step: isStep ? (total > 0 ? 1 : -1) : 0,
  }
}
