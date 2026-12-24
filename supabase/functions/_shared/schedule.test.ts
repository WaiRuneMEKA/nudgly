// The app and the Edge Functions use the same code from shared/. Its own tests run in Node.js, so
// this checks that Deno can load it and its packages.
import assert from 'node:assert/strict'
import { getAlerts } from '../../../shared/alerts.ts'
import { getOccurrences } from '../../../shared/recurrence.ts'

const item = {
  kind: 'task' as const,
  all_day: false,
  start_at: '2026-03-07T14:00:00Z',
  end_at: null,
  start_date: null,
  end_date: null,
  timezone: 'America/New_York',
  rrule: 'FREQ=WEEKLY;BYDAY=SA,SU;UNTIL=20260314',
  deleted_at: null,
}
const states = [{ occurrence_key: '2026-03-07', completed_at: '2026-03-07T00:00:00Z', is_cancelled: false }]

Deno.test('Deno expands a series and keeps the local time when the clocks change', () => {
  const occurrences = getOccurrences(item, states, {
    from: '2026-03-01',
    to: '2026-03-31',
    timezone: 'Asia/Bangkok',
  })
  assert.deepEqual(
    occurrences.map(({ key, time }) => [key, time.allDay ? null : time.start.toISOString()]),
    [
      ['2026-03-07', '2026-03-07T14:00:00.000Z'],
      ['2026-03-08', '2026-03-08T13:00:00.000Z'],
      ['2026-03-14', '2026-03-14T13:00:00.000Z'],
    ],
  )
})

Deno.test('Deno calculates alerts', () => {
  const reminder = {
    type: 'relative' as const,
    minutes_before: 60,
    days_before: null,
    at_time: null,
    remind_at: null,
  }
  const range = { from: new Date('2026-03-01T00:00:00Z'), to: new Date('2026-04-01T00:00:00Z') }
  assert.deepEqual(
    getAlerts(item, states, [reminder], range).map(({ fireAt }) => fireAt.toISOString()),
    ['2026-03-08T12:00:00.000Z', '2026-03-14T12:00:00.000Z'],
  )
})
