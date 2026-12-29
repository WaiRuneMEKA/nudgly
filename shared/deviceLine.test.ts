import { expect, test } from 'vitest'
import { getDeviceLine } from './deviceLine.ts'

const NOW = new Date('2026-12-29T14:00:00Z')
const describe = (createdAt: string, lastSuccessAt: string | null = null) =>
  getDeviceLine({ createdAt, lastSuccessAt }, NOW, 'Asia/Bangkok')

test('says when a device got something last, in the given timezone', () => {
  expect(describe('2026-12-24T05:00:00Z', '2026-12-29T13:42:10.5+00:00')).toBe(
    'Last notification Dec 29 at 20:42',
  )
  expect(describe('2025-12-24T05:00:00Z', '2025-12-31T16:59:00Z')).toBe(
    'Last notification Dec 31, 2025 at 23:59',
  )
})

test('says when it was added before the first one', () => {
  expect(describe('2026-12-23T18:00:00Z')).toBe('Added Dec 24')
  expect(describe('2025-06-01T05:00:00Z')).toBe('Added Jun 1, 2025')
})
