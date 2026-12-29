import { expect, test } from 'vitest'
import { NO_REPEAT } from '../../../shared/repeatChoices'
import type { ItemDraft } from './draft'
import { createPreview, toAlone, toSeries } from './preview'

const DRAFT: ItemDraft = {
  categoryId: 'c1',
  title: 'Picnic',
  location: '',
  course: '',
  priority: 0,
  url: '',
  notes: '',
  schedule: {
    kind: 'event',
    hasDate: true,
    allDay: false,
    startDate: '2026-12-26',
    startTime: '10:00',
    endDate: '2026-12-26',
    endTime: '11:00',
  },
  repeat: NO_REPEAT,
  alerts: [],
}
const preview = (change: Partial<ItemDraft>, schedule: Partial<ItemDraft['schedule']> = {}) =>
  createPreview(
    { ...DRAFT, ...change, schedule: { ...DRAFT.schedule, ...schedule } },
    {
      id: 'i1',
      stored: undefined,
      color: '#FF9500',
      timezone: 'Asia/Bangkok',
      original: undefined,
    },
  )

test('a new item shows as it is typed, and is not stored', () => {
  expect(preview({})).toMatchObject({
    id: 'i1',
    title: 'Picnic',
    start_at: '2026-12-26T03:00:00.000Z',
    end_at: '2026-12-26T04:00:00.000Z',
    color: '#FF9500',
    rev: 0,
  })
  expect(preview({ title: '  ' })?.title).toBe('New Event')
  expect(preview({ title: '' }, { kind: 'task' })).toMatchObject({ title: 'New Task', end_at: null })
})

test('an end before the start is drawn as a short item', () => {
  expect(preview({}, { endTime: '09:00' })?.end_at).toBe('2026-12-26T04:00:00.000Z')
  expect(preview({}, { allDay: true, endDate: '2026-12-01' })?.end_date).toBe('2026-12-26')
})

test('a date that no item can have is not drawn', () => {
  expect(preview({}, { startDate: '1900-01-01' })).toBeNull()
})

const state = (occurrence_key: string, completed_at: string | null) => ({
  occurrence_key,
  completed_at,
  is_cancelled: false,
})

test('the completion goes along with the open occurrence, and with the first one of a new series', () => {
  const item = preview({ repeat: { choice: 'daily', weekdays: [], until: null } })
  if (!item) throw new Error('No preview')
  const [first, second] = ['2026-12-20T05:00:00Z', '2026-12-21T05:00:00Z']
  const series = { ...item, states: [state('2026-12-26', first), state('2026-12-27', second)] }
  expect(toAlone(series, '2026-12-27').states).toEqual([state('single', second)])
  expect(toAlone(series, '2026-12-28').states).toEqual([])
  expect(toSeries(series)).toBe(series)
  expect(toSeries({ ...item, states: [state('single', first)] }).states).toEqual([
    state('2026-12-26', first),
  ])
})
