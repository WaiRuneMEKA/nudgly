import { expect, test } from 'vitest'
import { showKept, takeRows, withKept, type KeptTask } from './keptTasks'
import type { OccurrenceState } from './recurrence'
import { getCompletedList, getToDoList, DEFAULT_TASK_PREFERENCES, NO_FILTER } from './taskList'
import { completed, createAllDay } from './testItems'

const NOW = new Date(2026, 11, 23, 12)
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone

const createTask = (id: string, date: string, rrule: string | null = null) => ({
  ...createAllDay(date, { rrule }),
  id,
  title: id,
  category_id: 'c1',
  course: '',
  priority: 0,
  created_at: '2026-12-01T00:00:00Z',
  states: [] as OccurrenceState[],
})
const categories = [{ id: 'c1', name: 'Homework', is_visible: true }]
const daily = createTask('daily', '2026-12-24', 'FREQ=DAILY')
const single = createTask('single', '2026-12-25')
const keep = (itemId: string, key: string, before?: OccurrenceState): KeptTask => ({
  id: `${itemId} ${key}`,
  itemId,
  key,
  before,
})
type Items = readonly (typeof daily)[]
const getToDo = (items: Items) =>
  getToDoList(items, categories, DEFAULT_TASK_PREFERENCES, NOW, timezone).groups
const getRows = (groups: Readonly<ReturnType<typeof getToDo>>) =>
  groups.flatMap(({ rows }) =>
    rows.map(({ id, occurrence }) => `${id} ${occurrence.completedAt === null ? 'open' : 'done'}`),
  )

test('a completed task stays in its place, and the next one of its series waits', () => {
  const items = [{ ...daily, states: [completed('2026-12-24')] }, single]
  expect(getRows(getToDo(items))).toEqual(['daily 2026-12-25 open', 'single single open'])

  const kept = [keep('daily', '2026-12-24')]
  const groups = getToDo(withKept(items, kept))
  expect(getRows(showKept(groups, kept, items))).toEqual([
    'daily 2026-12-24 done',
    'single single open',
  ])
})

test('a task that is opened again stays among the completed ones', () => {
  const kept = [keep('single', 'single', completed('single'))]
  const items = [daily, single]
  const { groups } = getCompletedList(withKept(items, kept), categories, NO_FILTER, timezone)
  expect(getRows(showKept(groups, kept, items))).toEqual(['single single open'])
})

test('a kept row shows what changed meanwhile, and goes when its task is gone', () => {
  const kept = [keep('single', 'single')]
  const items = [{ ...single, title: 'New name' }]
  expect(showKept(getToDo(withKept(items, kept)), kept, items)[0]?.rows[0]?.item.title).toBe(
    'New name',
  )
  expect(getToDo(withKept([], kept))).toEqual([])
})

test('nothing is calculated again while no row is kept', () => {
  const items = [daily, single]
  expect(withKept(items, [])).toBe(items)
  expect(withKept(items, [keep('single', 'single')])[0]).toBe(daily)
})

test('a long list ends within a group, whose count stays', () => {
  const items = ['a', 'b', 'c'].map((id) => createTask(id, '2026-12-25'))
  const groups = getToDo([daily, ...items])
  expect(takeRows(groups, 4)).toEqual({ groups, hasMore: false })
  const part = takeRows(groups, 2)
  expect(part.hasMore).toBe(true)
  expect(getRows(part.groups)).toHaveLength(2)
  expect(part.groups[0]?.counts.shown).toBe(4)
  expect(takeRows(groups, 0)).toEqual({ groups: [], hasMore: true })
})
