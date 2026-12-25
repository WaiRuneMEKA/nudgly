import { expect, test } from 'vitest'
import { moveWheel, WHEEL_AT_REST } from './wheelSteps.ts'

/** The steps of events that come at the given distance in time. */
function getSteps(deltas: readonly number[], everyMs = 16, start = 1000) {
  let state = WHEEL_AT_REST
  return deltas.map((delta, index) => {
    const result = moveWheel(state, { delta, time: start + index * everyMs })
    state = result.state
    return result.step
  })
}
const sum = (steps: number[]) => steps.reduce((total, step) => total + step, 0)

/** Fingers that speed up, and then the momentum that gets slower for about a second */
const SWIPE = [2, 6, 14, 30, 48, 60, ...Array.from({ length: 60 }, (_, i) => 60 * 0.93 ** i)]

test('a swipe with its momentum is one step', () => {
  expect(sum(getSteps(SWIPE))).toBe(1)
  expect(sum(getSteps(SWIPE.map((delta) => -delta)))).toBe(-1)
})

test('a small movement is no step', () => {
  expect(sum(getSteps([2, 3, 4, 3, 2]))).toBe(0)
})

test('small movements with pauses between them do not add up', () => {
  expect(sum(getSteps([20, 20, 20, 20], 400))).toBe(0)
})

test('another swipe during the momentum is another step', () => {
  expect(sum(getSteps([...SWIPE.slice(0, 40), ...SWIPE]))).toBe(2)
  expect(sum(getSteps([...SWIPE.slice(0, 40), ...SWIPE.map((delta) => -delta)]))).toBe(0)
})

test('each notch of a mouse wheel is a step', () => {
  expect(getSteps([100, 100, 100], 300)).toEqual([1, 1, 1])
  expect(getSteps([-120, -120], 300)).toEqual([-1, -1])
})

test('events without movement change nothing', () => {
  expect(moveWheel(WHEEL_AT_REST, { delta: 0, time: 5 })).toEqual({
    state: WHEEL_AT_REST,
    step: 0,
  })
})
