import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useToday } from './useToday'

const MINUTE = 60 * 1000

afterEach(() => {
  vi.useRealTimers()
})

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

test('changes at each local midnight while the page stays open', () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 23, 58, 30) })
  const { result } = renderHook(() => useToday())

  advance(1.5 * MINUTE - 1)
  expect(result.current.getDate()).toBe(30)
  advance(1)
  expect(result.current.getDate()).toBe(31)

  advance(24 * 60 * MINUTE)
  expect(result.current).toEqual(new Date(2027, 0, 1))
})

test('catches up soon after the computer slept past midnight', () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 31, 20) })
  const { result } = renderHook(() => useToday())
  // The clock moves on but the timers do not.
  vi.setSystemTime(new Date(2027, 0, 1, 8))
  advance(MINUTE)
  expect(result.current.getFullYear()).toBe(2027)
})

test('stops its timer on unmount', () => {
  vi.useFakeTimers()
  const { unmount } = renderHook(() => useToday())
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})
