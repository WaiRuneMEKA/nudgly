import { expect, test } from 'vitest'
import { getMovedFields } from './itemMoves'
import type { ItemWithDetails } from './items'

const ITEM = {
  id: 'i1',
  category_id: 'c1',
  title: 'Exam',
  notes: 'Two pens',
  location: 'Hall 4',
  url: '',
  course: 'Botany',
  priority: 3,
  rrule: null,
  kind: 'event',
  all_day: false,
  start_at: '2026-12-29T02:00:00+00:00',
  end_at: '2026-12-29T03:30:00+00:00',
  start_date: null,
  end_date: null,
  timezone: 'Europe/Paris',
  rev: 1,
  states: [],
  reminders: [
    {
      id: 'r1',
      type: 'relative',
      minutes_before: 1440,
      days_before: null,
      at_time: null,
      remind_at: null,
    },
  ],
} as unknown as ItemWithDetails

const { all_day, start_at, end_at, start_date, end_date, timezone } = ITEM
const TIMES = { all_day, start_at, end_at, start_date, end_date, timezone }

test('a move sends every field and the alerts as they were', () => {
  const start = '2026-12-30T02:00:00.000Z'
  expect(getMovedFields(ITEM, { ...TIMES, start_at: start }, '09:00')).toEqual({
    category_id: 'c1',
    title: 'Exam',
    notes: 'Two pens',
    location: 'Hall 4',
    url: '',
    course: 'Botany',
    priority: 3,
    rrule: null,
    ...TIMES,
    start_at: start,
    reminders: [
      {
        type: 'relative',
        minutes_before: 1440,
        days_before: null,
        at_time: null,
        remind_at: null,
      },
    ],
  })
})

test('alerts fit an item that now takes the whole day', () => {
  const day = '2026-12-29'
  const schedule = {
    ...TIMES,
    all_day: true,
    start_at: null,
    end_at: null,
    start_date: day,
    end_date: day,
  }
  expect(getMovedFields(ITEM, schedule, '08:00').reminders).toEqual([
    {
      type: 'all_day',
      minutes_before: null,
      days_before: 1,
      at_time: '08:00',
      remind_at: null,
    },
  ])
})
