import { expect, test } from 'vitest'
import {
  getHalfHour,
  getMarkedTimes,
  NEW_TASK_PATH,
  readNewItemKind,
  readNewItemQuery,
  toNewItemQuery,
  withTimes,
  type NewItemTimes,
} from './newItemTimes.ts'
import { createSchedule } from './schedule.ts'

const read = (query: string) => readNewItemQuery(new URLSearchParams(query))
const DAY: NewItemTimes = {
  date: '2026-12-29',
  allDay: false,
  time: null,
  end: null,
}

test('what the calendar writes is read again', () => {
  for (const times of [
    DAY,
    { ...DAY, time: '09:30' },
    { ...DAY, time: '23:00', end: { date: '2026-12-30', time: '00:30' } },
    { ...DAY, allDay: true },
    { ...DAY, allDay: true, end: { date: '2026-12-31', time: null } },
    // One marked day is not the same as a day that was only clicked.
    { ...DAY, allDay: true, end: { date: '2026-12-29', time: null } },
  ]) {
    expect(read(toNewItemQuery(times))).toEqual(times)
  }
})

test('what makes no sense is left out', () => {
  expect(read('')).toBeNull()
  expect(read('date=2026-02-30&time=09:00')).toBeNull()
  expect(read('date=1800-01-01')).toBeNull()
  expect(read('date=2026-12-29&time=24:00')).toEqual(DAY)
  expect(read('date=2026-12-29&time=9:00')).toEqual(DAY)
  expect(read('date=2026-12-29&endTime=10:00')).toEqual(DAY)
  const nine = { ...DAY, time: '09:00' }
  expect(read('date=2026-12-29&time=09:00&endTime=09:00')).toEqual(nine)
  expect(read('date=2026-12-29&time=09:00&endTime=25:00')).toEqual(nine)
  expect(read('date=2026-12-29&time=09:00&endDate=2026-12-28&endTime=10:00')).toEqual(nine)
  expect(read('date=2026-12-29&allDay=1&endDate=2026-12-01')).toEqual({
    ...DAY,
    allDay: true,
  })
})

test('a new item can be asked to be a task', () => {
  const readKind = (query: string) => readNewItemKind(new URLSearchParams(query))
  const [, query = ''] = NEW_TASK_PATH.split('?')
  expect(readKind(query)).toBe('task')
  expect(read(query)).toBeNull()
  expect(readKind('')).toBeNull()
  expect(readKind('kind=event')).toBeNull()
  expect(readKind(toNewItemQuery(DAY))).toBeNull()
  expect(readKind('date=2026-12-29&kind=task')).toBe('task')
  expect(read('date=2026-12-29&kind=task')).toEqual(DAY)
})

test('a place in the timeline means its half hour', () => {
  const at = (time: string) => getHalfHour(Date.parse(`2026-12-29T${time}:00Z`)).time
  expect(at('09:00')).toBe('09:00')
  expect(at('09:29')).toBe('09:00')
  expect(at('09:45')).toBe('09:30')
  expect(at('23:59')).toBe('23:30')
})

test('marked times and days', () => {
  const at = (text: string) => Date.parse(`${text}Z`)
  expect(getMarkedTimes(at('2026-12-29T23:00'), at('2026-12-30T00:00'), false)).toEqual({
    ...DAY,
    time: '23:00',
    end: { date: '2026-12-30', time: '00:00' },
  })
  expect(getMarkedTimes(at('2026-12-29'), at('2026-12-30'), true)).toEqual({
    ...DAY,
    allDay: true,
    end: { date: '2026-12-29', time: null },
  })
  expect(getMarkedTimes(at('2026-12-29'), at('2027-01-01'), true).end?.date).toBe('2026-12-31')
})

test('the times go into the schedule of the form', () => {
  const now = new Date('2026-12-23T05:00:00Z')
  const schedule = createSchedule('event', '2026-12-29', now, 'Asia/Bangkok')
  expect(withTimes(schedule, DAY)).toBe(schedule)
  expect(withTimes(schedule, { ...DAY, time: '23:30' })).toMatchObject({
    startTime: '23:30',
    endDate: '2026-12-30',
    endTime: '00:30',
  })
  expect(
    withTimes(schedule, {
      ...DAY,
      allDay: true,
      end: { date: '2026-12-31', time: null },
    }),
  ).toMatchObject({
    allDay: true,
    startDate: '2026-12-29',
    endDate: '2026-12-31',
  })
})
