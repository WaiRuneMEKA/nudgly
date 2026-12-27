import { expect, test } from 'vitest'
import type { Category } from '../../data/categories'
import type { ItemWithDetails } from '../../data/items'
import {
  createDraft,
  createDraftSchema,
  readDraft,
  describeKeptTexts,
  getDefaultCategory,
  getTypedTexts,
  isSameApartFromTitle,
  toFields,
} from './draft'

const TIMEZONE = 'Asia/Bangkok'
const CONTEXT = {
  now: new Date('2026-12-23T05:20:00Z'),
  timezone: TIMEZONE,
  allDayAlertTime: '09:00',
}
const EVENTS = { id: 'c1', kind: 'event', default_minutes_before: [60] } as Category
const TASKS = { id: 'c2', kind: 'task', default_minutes_before: [] as number[] } as Category
const VERSION = { id: 'i1', rev: 3, updated_at: '2026-12-01T00:00:00Z' }

const STORED = {
  ...VERSION,
  category_id: 'c1',
  kind: 'event',
  title: 'Call',
  notes: '',
  location: '',
  url: '',
  course: '',
  priority: 0,
  all_day: false,
  start_at: '2026-12-23T18:30:00+00:00',
  end_at: '2026-12-23T19:00:00+00:00',
  start_date: null,
  end_date: null,
  timezone: 'Europe/Paris',
  rrule: null,
  reminders: [
    { type: 'relative', minutes_before: 45, days_before: null, at_time: null, remind_at: null },
  ],
} as unknown as ItemWithDetails

const isValid = (draft: unknown) => createDraftSchema(TIMEZONE).safeParse(draft).success

test('a new event with trimmed text and the alerts of its calendar', () => {
  const draft = { ...createDraft(EVENTS, '2026-12-23', CONTEXT), title: ' Picnic ' }
  expect(toFields(draft, TIMEZONE)).toEqual({
    rrule: null,
    category_id: 'c1',
    title: 'Picnic',
    location: '',
    course: '',
    priority: 0,
    url: '',
    notes: '',
    all_day: false,
    start_at: '2026-12-23T06:00:00.000Z',
    end_at: '2026-12-23T07:00:00.000Z',
    start_date: null,
    end_date: null,
    timezone: TIMEZONE,
    reminders: [
      { type: 'relative', minutes_before: 60, days_before: null, at_time: null, remind_at: null },
    ],
  })
})

test('a task without a date has no relative alerts', () => {
  const draft = createDraft({ ...TASKS, default_minutes_before: [60] }, '2026-12-23', CONTEXT)
  const undated = { ...draft, title: 'Someday', schedule: { ...draft.schedule, hasDate: false } }
  expect(toFields(undated, TIMEZONE)).toMatchObject({
    all_day: false,
    start_at: null,
    end_at: null,
    start_date: null,
    end_date: null,
    reminders: [],
  })
})

const readOriginal = (item: ItemWithDetails, timezone = TIMEZONE) => {
  const draft = readDraft(item, { ...CONTEXT, timezone })
  return { draft, original: { schedule: draft.schedule, item } }
}

test('an unchanged schedule keeps its instants and its timezone', () => {
  const { draft, original } = readOriginal(STORED)
  expect(draft.schedule).toMatchObject({ startDate: '2026-12-24', startTime: '01:30' })
  expect(toFields({ ...draft, title: 'Phone' }, TIMEZONE, original)).toMatchObject({
    title: 'Phone',
    timezone: 'Europe/Paris',
    start_at: '2026-12-23T18:30:00+00:00',
    reminders: [{ minutes_before: 45 }],
  })
})

test('a changed schedule takes the timezone of the device', () => {
  const { draft, original } = readOriginal(STORED)
  const schedule = { ...draft.schedule, endTime: '03:00' }
  expect(toFields({ ...draft, schedule }, TIMEZONE, original)).toMatchObject({
    timezone: TIMEZONE,
    start_at: '2026-12-23T18:30:00+00:00',
    end_at: '2026-12-23T20:00:00.000Z',
  })
})

test('an end that a clock shows before the start can still be saved', () => {
  // 01:45 before the clocks go back until 01:15 after that
  const night = {
    ...STORED,
    start_at: '2026-11-01T05:45:00+00:00',
    end_at: '2026-11-01T06:15:00+00:00',
  }
  const { draft, original } = readOriginal(night, 'America/New_York')
  const change = { ...draft, title: 'Shift' }
  expect(createDraftSchema('America/New_York', original).safeParse(change).success).toBe(true)
  expect(toFields(change, 'America/New_York', original)).toMatchObject({
    start_at: night.start_at,
    end_at: night.end_at,
  })
})

test('repeated alerts are saved once', () => {
  const { draft } = readOriginal(STORED)
  const fields = toFields({ ...draft, alerts: [...draft.alerts, ...draft.alerts] }, TIMEZONE)
  expect(fields.reminders).toHaveLength(1)
})

test('the notes are checked as they are saved', () => {
  const draft = { ...createDraft(EVENTS, '2026-12-23', CONTEXT), title: 'x' }
  expect(isValid({ ...draft, notes: `${'n'.repeat(10_000)}  \n` })).toBe(true)
  const indented = { ...draft, notes: `  ${'n'.repeat(10_000)}` }
  expect(toFields(indented, TIMEZONE).notes).toHaveLength(10_002)
  expect(isValid(indented)).toBe(false)
})

test('typed text is kept for a new version, and says what it replaces', () => {
  const { draft: before } = readOriginal(STORED)
  const typed = getTypedTexts(before, { ...before, title: 'Mine', notes: 'My notes' })
  expect(typed).toEqual({ title: 'Mine', notes: 'My notes' })
  const text = describeKeptTexts(typed, before, { ...before, title: 'Theirs' })
  expect(text).toContain('your own text in: Title, Notes.')
  expect(text).toContain('replaces what the other device wrote in: Title.')
  expect(describeKeptTexts({}, before, before)).toBe('This is the new version.')
})

test('the limits are those of the database', () => {
  const draft = { ...createDraft(EVENTS, '2026-12-23', CONTEXT), title: 'x' }
  expect(isValid(draft)).toBe(true)
  for (const [name, limit] of [
    ['title', 200],
    ['location', 500],
    ['course', 100],
    ['notes', 10_000],
  ] as const) {
    // One character each, although JavaScript counts two.
    expect(isValid({ ...draft, [name]: '🎉'.repeat(limit) }), name).toBe(true)
    expect(isValid({ ...draft, [name]: 'x'.repeat(limit + 1) }), name).toBe(false)
  }
  expect(isValid({ ...draft, title: '  ' })).toBe(false)
  expect(isValid({ ...draft, url: 'javascript:alert(1)' })).toBe(false)
  expect(isValid({ ...draft, url: 'example.com' })).toBe(true)
  expect(isValid({ ...draft, schedule: { ...draft.schedule, endTime: '01:00' } })).toBe(false)
})

test('times that were chosen in the calendar', () => {
  const day = '2026-12-29'
  const timed = createDraft(EVENTS, day, CONTEXT, {
    date: day,
    allDay: false,
    time: '22:30',
    end: { date: '2026-12-30', time: '00:15' },
  })
  expect(toFields(timed, TIMEZONE)).toMatchObject({
    start_at: '2026-12-29T15:30:00.000Z',
    end_at: '2026-12-29T17:15:00.000Z',
  })
  const allDay = createDraft(EVENTS, day, CONTEXT, {
    date: day,
    allDay: true,
    time: null,
    end: null,
  })
  expect(toFields(allDay, TIMEZONE)).toMatchObject({
    all_day: true,
    start_date: day,
    end_date: day,
    reminders: [{ type: 'all_day' }],
  })
})

test('a new item without a title is empty when nothing else was filled in', () => {
  const draft = createDraft(EVENTS, '2026-12-23', CONTEXT, null, 'New Event')
  expect(draft.title).toBe('New Event')
  expect(isSameApartFromTitle(draft, { ...draft, title: '' })).toBe(true)
  expect(isSameApartFromTitle(draft, { ...draft, notes: 'Milk' })).toBe(false)
  expect(isSameApartFromTitle(draft, { ...draft, alerts: [] })).toBe(false)
  const schedule = { ...draft.schedule, endTime: '18:00' }
  expect(isSameApartFromTitle(draft, { ...draft, schedule })).toBe(false)
})

test('the calendar of a new item', () => {
  const category = (id: string, kind: Category['kind'], changes: Partial<Category> = {}) =>
    ({ id, kind, is_visible: true, archived_at: null, ...changes }) as Category
  const hidden = { is_visible: false }
  const archived = { archived_at: '2026-12-01T00:00:00Z' }
  const all = [
    category('old', 'task', archived),
    category('t1', 'task', hidden),
    category('t2', 'task'),
    category('e1', 'event', hidden),
    category('e2', 'event'),
  ]
  const getId = (kind: 'task' | null, categories = all) => getDefaultCategory(categories, kind)?.id
  expect(getId(null)).toBe('e2')
  expect(getId('task')).toBe('t2')
  // Hidden ones are better than the other kind.
  expect(getId(null, all.slice(0, 4))).toBe('e1')
  expect(getId('task', all.slice(0, 2))).toBe('t1')
  expect(getId(null, all.slice(0, 3))).toBe('t1')
  // Without a calendar for tasks, as without a wish
  expect(getId('task', [category('old', 'task', archived), ...all.slice(3)])).toBe('e2')
  expect(getId('task', [])).toBeUndefined()
})
