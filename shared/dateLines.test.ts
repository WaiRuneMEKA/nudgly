import { expect, test } from 'vitest'
import { getDateLines, getRepeatText, getScheduleLine } from './dateLines'
import { getOccurrencesByDate, getUndatedOccurrence } from './recurrence'
import { NO_REPEAT } from './repeatChoices'

const ZONE = 'Asia/Bangkok'
const ITEM = {
  id: 'a',
  title: 'Title',
  states: [],
  kind: 'event' as 'event' | 'task',
  all_day: false,
  start_at: null as string | null,
  end_at: null as string | null,
  start_date: null as string | null,
  end_date: null as string | null,
  timezone: ZONE,
  rrule: null as string | null,
  deleted_at: null,
}
const task = { kind: 'task' as const }
const at = (start: string, end: string | null = null) => ({
  start_at: `${start}:00+07:00`,
  end_at: end && `${end}:00+07:00`,
})
const allDay = (start_date: string, end_date = start_date) => ({
  all_day: true,
  start_date,
  end_date,
})

test.each([
  [
    'at a time',
    at('2026-12-08T09:15', '2026-12-08T11:45'),
    ['Tuesday, Dec 8, 2026', 'from 9:15 to 11:45'],
  ],
  [
    'until midnight',
    at('2026-12-08T22:00', '2026-12-09T00:00'),
    ['Tuesday, Dec 8, 2026', 'from 22:00 to 0:00'],
  ],
  [
    'past midnight',
    at('2026-12-31T22:00', '2027-01-01T06:30'),
    ['from 22:00 Thu, Dec 31, 2026', 'to 6:30 Fri, Jan 1, 2027'],
  ],
  [
    'until the midnight of a later day',
    at('2026-12-08T22:00', '2026-12-11T00:00'),
    ['from 22:00 Tue, Dec 8, 2026', 'to 0:00 Fri, Dec 11, 2026'],
  ],
  ['one day', allDay('2026-12-08'), ['Tuesday, Dec 8, 2026', 'All day']],
  [
    'several days',
    allDay('2026-12-08', '2026-12-10'),
    ['All day from Tue, Dec 8, 2026', 'to Thu, Dec 10, 2026'],
  ],
  [
    'a task at a time',
    { ...task, ...at('2026-12-08T09:15') },
    ['Due Tuesday, Dec 8, 2026', 'at 9:15'],
  ],
  ['a task on a day', { ...task, ...allDay('2026-12-08') }, ['Due Tuesday, Dec 8, 2026']],
  [
    'a series',
    { ...allDay('2026-12-08'), rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU;UNTIL=20270105' },
    ['Tuesday, Dec 8, 2026', 'All day', 'Repeats every 2 weeks until Tue, Jan 5, 2027'],
  ],
  [
    'a series on several weekdays',
    { ...allDay('2026-12-08'), rrule: 'FREQ=WEEKLY;BYDAY=TU,SU' },
    ['Tuesday, Dec 8, 2026', 'All day', 'Repeats every week on Sun and Tue'],
  ],
  [
    'a series that has another date in its own timezone',
    {
      ...task,
      ...at('2026-12-09T03:00'),
      timezone: 'Europe/Paris',
      rrule: 'FREQ=WEEKLY;BYDAY=TU,SU;UNTIL=20270103',
    },
    [
      'Due Wednesday, Dec 9, 2026',
      'at 3:00',
      'Repeats every week on Mon and Wed until Mon, Jan 4, 2027',
    ],
  ],
])('%s', (_name, change, lines) => {
  const item = { ...ITEM, ...change }
  const [occurrence] = getOccurrencesByDate(item, [], '2026-12-01', '2026-12-31')
  if (!occurrence) throw new Error('No occurrence')
  expect(getDateLines(item, occurrence, ZONE)).toEqual(lines)
})

test('a task without a date', () => {
  const item = { ...ITEM, ...task }
  const occurrence = getUndatedOccurrence(item, [])
  if (!occurrence) throw new Error('No occurrence')
  expect(getDateLines(item, occurrence, ZONE)).toEqual(['No date'])
})

const SCHEDULE = {
  kind: 'event' as 'event' | 'task',
  hasDate: true,
  allDay: false,
  startDate: '2026-12-26',
  startTime: '10:00',
  endDate: '2026-12-26',
  endTime: '11:00',
}

test.each([
  [{}, 'Dec 26, 2026', '10:00 – 11:00'],
  [{ endDate: '2026-12-27', endTime: '00:00' }, 'Dec 26, 2026', '10:00 – 00:00'],
  [{ endDate: '2026-12-27' }, 'Dec 26, 2026 10:00 – Dec 27, 2026 11:00', ''],
  [{ allDay: true }, 'Dec 26, 2026', 'All day'],
  [{ allDay: true, endDate: '2026-12-28' }, 'Dec 26, 2026 – Dec 28, 2026', 'All day'],
  [{ kind: 'task' as const }, 'Due Dec 26, 2026', '10:00'],
  [{ kind: 'task' as const, allDay: true }, 'Due Dec 26, 2026', ''],
  [{ kind: 'task' as const, hasDate: false }, 'No date', ''],
])('one line for %j', (change, date, time) => {
  expect(getScheduleLine({ ...SCHEDULE, ...change })).toEqual({ date, time })
})

test('the long line has the weekday', () => {
  expect(getScheduleLine(SCHEDULE, true).date).toBe('Saturday, December 26, 2026')
})

test('the value of Repeat', () => {
  expect(getRepeatText(NO_REPEAT)).toBe('Never')
  expect(getRepeatText({ choice: 'biweekly', weekdays: ['MO'], until: null })).toBe('Every 2 weeks')
  expect(getRepeatText({ choice: 'daily', weekdays: [], until: '2026-12-31' })).toBe(
    'Every day until Thu, Dec 31, 2026',
  )
})
