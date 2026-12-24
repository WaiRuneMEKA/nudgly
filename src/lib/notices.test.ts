import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createNotices } from './notices'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

test('a notice goes away by itself only when it has a time', () => {
  const notices = createNotices()
  notices.show({ text: 'Deleted', lastsMs: 1000 })
  vi.advanceTimersByTime(1000)
  expect(notices.get()).toBeNull()
  notices.show({ text: 'Failed' })
  vi.advanceTimersByTime(100_000)
  expect(notices.get()?.text).toBe('Failed')
})

test('the time of a notice does not end the next one', () => {
  const notices = createNotices()
  const listener = vi.fn()
  notices.subscribe(listener)
  notices.show({ text: 'Deleted', lastsMs: 1000 })
  notices.show({ text: 'Failed' })
  vi.advanceTimersByTime(1000)
  expect(notices.get()?.text).toBe('Failed')
  expect(listener).toHaveBeenCalledTimes(2)
})
