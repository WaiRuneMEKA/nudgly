import { describe, expect, it } from 'vitest'
import {
  fitsStep,
  getNearestRow,
  getRowLook,
  setHour,
  setMinute,
  toggleStep,
  typeDigit,
  VISIBLE_ROWS,
  wrap,
} from './timeWheel.ts'

describe('wrap', () => {
  it('goes around in both directions', () => {
    expect(wrap(24, 24)).toBe(0)
    expect(wrap(-1, 24)).toBe(23)
    expect(wrap(-61, 60)).toBe(59)
    expect(wrap(7, 12)).toBe(7)
  })
})

describe('the step of the minutes', () => {
  it('fits only times that it can show', () => {
    expect(fitsStep('09:35', 5)).toBe(true)
    expect(fitsStep('23:59', 5)).toBe(false)
    expect(fitsStep('23:59', 1)).toBe(true)
  })

  it('changes unless the time would be rounded', () => {
    expect(toggleStep('09:35', 5)).toBe(1)
    expect(toggleStep('09:35', 1)).toBe(5)
    expect(toggleStep('09:37', 1)).toBe(1)
  })
})

it('changes one part of a time and keeps the other', () => {
  expect(setHour('23:59', 5)).toBe('05:59')
  expect(setMinute('23:59', 0)).toBe('23:00')
})

describe('getNearestRow', () => {
  it('snaps to the closest row with a number, over midnight too', () => {
    // Row 300 of 24 hours is 12, because 300 = 12 * 24 + 12.
    expect(getNearestRow(300, 12, 24)).toBe(300)
    expect(getNearestRow(300, 14, 24)).toBe(302)
    expect(getNearestRow(311, 0, 24)).toBe(312)
    expect(getNearestRow(312, 23, 24)).toBe(311)
  })

  it('always gives a row that shows the number, at most half a turn away', () => {
    for (const count of [12, 24, 60]) {
      for (let row = 290; row < 290 + count; row += 0.5) {
        for (let index = 0; index < count; index++) {
          const next = getNearestRow(row, index, count)
          expect(wrap(next, count)).toBe(index)
          expect(Math.abs(next - Math.round(row))).toBeLessThanOrEqual(count / 2)
        }
      }
    }
  })
})

it('puts typed digits together until they no longer fit', () => {
  expect(typeDigit('', '2', 23)).toBe('2')
  expect(typeDigit('2', '3', 23)).toBe('23')
  expect(typeDigit('2', '4', 23)).toBe('4')
  expect(typeDigit('0', '9', 23)).toBe('09')
  expect(typeDigit('09', '5', 59)).toBe('5')
})

describe('getRowLook', () => {
  it('bends the rows around a cylinder', () => {
    expect(getRowLook(0)).toEqual({ y: 0, scaleY: 1, opacity: 0.42 })
    const rows = Array.from({ length: VISIBLE_ROWS + 1 }, (_, row) => getRowLook(row))
    for (const [index, look] of rows.entries()) {
      const next = rows[index + 1]
      if (!look || !next) continue
      expect(next.y).toBeGreaterThan(look.y)
      expect(next.scaleY).toBeLessThan(look.scaleY)
      expect(next.opacity).toBeLessThan(look.opacity)
      expect(getRowLook(-index)?.y).toBeCloseTo(-look.y)
    }
  })

  it('has nothing on the back', () => {
    expect(getRowLook(VISIBLE_ROWS + 1)).toBeNull()
  })
})
