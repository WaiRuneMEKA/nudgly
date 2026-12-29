import { expect, test, vi } from 'vitest'
import { getDeviceKind, type DeviceKind } from './device'

test.each<[string, string, number, DeviceKind]>([
  ['an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)', 5, 'ios'],
  ['an iPad', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5, 'ios'],
  ['a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0, 'desktop'],
  ['an Android phone', 'Mozilla/5.0 (Linux; Android 10; K)', 5, 'android'],
  ['Linux', 'Mozilla/5.0 (X11; Linux x86_64)', 0, 'desktop'],
  ['Windows with a touch screen', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10, 'desktop'],
])('recognizes %s', (_name, userAgent, maxTouchPoints, kind) => {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints })
  expect(getDeviceKind()).toBe(kind)
})
