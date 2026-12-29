import { expect, test } from 'vitest'
import type { Reminder } from './alerts.ts'
import { createRelativeAlert } from './alertChoices.ts'
import { chooseDueAlert, getDueAlerts, isTooOld, type ItemWithAlerts } from './dueAlerts.ts'
import type { OccurrenceState, ScheduledItem } from './recurrence.ts'
import { completed, createItem } from './testItems.ts'

const create = (
  id: string,
  fields: Partial<ScheduledItem>,
  reminders: Reminder[] = [createRelativeAlert(0)],
  states: OccurrenceState[] = [],
): ItemWithAlerts => ({ ...createItem(fields), id, reminders, states })
const at = (time: string) => new Date(`2026-12-23T${time}Z`)
const find = (items: ItemWithAlerts[], hidden: string, now: string) =>
  getDueAlerts(items, at(hidden), at(now)).map(({ id, key }) => `${id} ${key}`)

const FIRST = create('first', { start_at: '2026-12-23T11:15:00Z' })
const SECOND = create('second', { start_at: '2026-12-23T11:20:00Z' })

test('finds what was due while the app was hidden, the last one first', () => {
  expect(find([FIRST, SECOND], '11:10:00', '11:30:00')).toEqual(['second single', 'first single'])
  expect(find([FIRST, SECOND], '11:10:00', '11:19:59')).toEqual(['first single'])
  // At this very moment
  expect(find([FIRST], '11:10:00', '11:15:00')).toEqual(['first single'])
})

test('a notification can come one minute late, and nothing older than 30 minutes counts', () => {
  expect(find([FIRST], '11:16:00', '11:17:00')).toEqual(['first single'])
  expect(find([FIRST], '11:16:01', '11:17:00')).toEqual([])
  expect(find([FIRST], '08:00:00', '11:45:00')).toEqual(['first single'])
  expect(find([FIRST], '08:00:00', '11:45:01')).toEqual([])
  expect(isTooOld({ fireAt: at('11:15:00') }, at('11:45:00'))).toBe(false)
  expect(isTooOld({ fireAt: at('11:15:00') }, at('11:45:01'))).toBe(true)
})

test('names the occurrence of a series, and leaves out what is completed', () => {
  const rrule = 'FREQ=DAILY'
  const start_at = '2026-12-20T11:15:00Z'
  expect(find([create('daily', { start_at, rrule })], '11:10:00', '11:16:00')).toEqual([
    'daily 2026-12-23',
  ])
  // A day before the occurrence
  const early = create('daily', { start_at, rrule }, [createRelativeAlert(1440)])
  expect(find([early], '11:10:00', '11:16:00')).toEqual(['daily 2026-12-24'])
  const done = create('daily', { start_at, rrule }, undefined, [completed('2026-12-23')])
  expect(find([done], '11:10:00', '11:16:00')).toEqual([])
})

test('chooses the last one that was not opened before and is not on the screen any more', () => {
  const alerts = getDueAlerts([FIRST, SECOND], at('11:10:00'), at('11:30:00'))
  const [second = '', first = ''] = alerts.map(({ tag }) => tag)
  const choose = (opened: string[], shown: string[]) =>
    chooseDueAlert(alerts, new Set(opened), shown)?.id
  expect(choose([], [])).toBe('second')
  expect(choose([], ['another'])).toBe('second')
  expect(choose([], [second])).toBe('first')
  expect(choose([second], [])).toBe('first')
  expect(choose([first], [second])).toBeUndefined()
})
