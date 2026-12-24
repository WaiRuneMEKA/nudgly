import { expect, test } from 'vitest'
import { WEEKDAYS } from './weekdays'

test('the week runs from Sunday to Saturday', () => {
  expect(WEEKDAYS.map((day) => day.short)).toEqual([
    'Sun',
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
  ])
  expect(WEEKDAYS.map((day) => day.letter).join('')).toBe('SMTWTFS')
})

test('only Saturday and Sunday are weekend days', () => {
  expect(WEEKDAYS.filter((day) => day.isWeekend).map((day) => day.name)).toEqual([
    'Sunday',
    'Saturday',
  ])
})
