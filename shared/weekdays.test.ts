import { expect, test } from 'vitest'
import { WEEKDAYS } from './weekdays'

test('the week runs from Monday to Sunday', () => {
  expect(WEEKDAYS.map((day) => day.short)).toEqual([
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
    'Sun',
  ])
  expect(WEEKDAYS.map((day) => day.letter).join('')).toBe('MTWTFSS')
})

test('only Saturday and Sunday are weekend days', () => {
  expect(WEEKDAYS.filter((day) => day.isWeekend).map((day) => day.name)).toEqual([
    'Saturday',
    'Sunday',
  ])
})
