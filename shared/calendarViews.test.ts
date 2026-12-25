import { expect, test } from 'vitest'
import { getViewTitle, moveView } from './calendarViews.ts'

const getText = (...[view, date]: Parameters<typeof getViewTitle>) => {
  const { strong, rest } = getViewTitle(view, date)
  return `${strong}|${rest}`
}

test('a title says the month, the day or the year', () => {
  expect(getText('month', '2026-12-23')).toBe('December|2026')
  expect(getText('year', '2026-12-23')).toBe('|2026')
  expect(getViewTitle('day', '2026-12-06')).toEqual({
    strong: 'December 6,',
    rest: '2026',
    weekday: 'Sunday',
  })
})

test('a week in two months or years names both', () => {
  expect(getText('week', '2026-12-23')).toBe('December|2026')
  expect(getText('week', '2026-12-02')).toBe('November – December|2026')
  expect(getText('week', '2026-12-31')).toBe('December 2026 – January|2027')
  expect(getText('week', '2027-01-01')).toBe('December 2026 – January|2027')
})

test('a step goes to the next or the previous part', () => {
  const today = '2026-12-23'
  expect(moveView('day', '2026-12-31', 1, today)).toBe('2027-01-01')
  expect(moveView('week', '2026-12-31', -1, today)).toBe('2026-12-24')
  expect(moveView('month', '2027-01-31', 1, today)).toBe('2027-02-01')
  expect(moveView('month', '2027-01-31', -1, today)).toBe(today)
  expect(moveView('year', '2025-01-01', 1, today)).toBe(today)
  expect(moveView('year', '2026-12-23', 1, today)).toBe('2027-01-01')
})

test('a step stays in the years of the calendar', () => {
  const today = '2026-12-23'
  expect(moveView('day', '1900-01-01', -1, today)).toBe('1900-01-01')
  expect(moveView('week', '2199-12-30', 1, today)).toBe('2199-12-31')
  expect(moveView('month', '1900-01-05', -1, today)).toBe('1900-01-01')
  expect(moveView('year', '2199-05-05', 1, today)).toBe('2199-01-01')
})
