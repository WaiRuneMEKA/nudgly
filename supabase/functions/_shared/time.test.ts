import assert from 'node:assert/strict'
import { formatBangkokTime } from './time.ts'

Deno.test('times are shown in Bangkok time, 24-hour clock', () => {
  assert.equal(formatBangkokTime(new Date('2026-12-23T02:05:00Z')), '09:05')
  assert.equal(formatBangkokTime(new Date('2026-12-23T17:00:00Z')), '00:00')
})
