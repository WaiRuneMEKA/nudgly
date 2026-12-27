import { describe, expect, test } from 'vitest'
import type { DueGroup } from './dueDate.ts'
import type { OccurrenceState, OccurrenceTime, ScheduledItem } from './recurrence.ts'
import {
  DEFAULT_TASK_PREFERENCES,
  getActiveFilter,
  getCompletedList,
  getDueCounts,
  getTaskCourses,
  getTaskDateText,
  getToDoList,
  isDefaultPreferences,
  NO_FILTER,
  type TaskCategory,
  type TaskFilter,
  type TaskList,
  type TaskListItem,
  type TaskPreferences,
} from './taskList.ts'
import { cancelled, completed, createAllDay, createItem } from './testItems.ts'

const BANGKOK = 'Asia/Bangkok'
/** A Wednesday */
const NOW = new Date('2026-12-23T12:00:00+07:00')

const CATEGORIES: TaskCategory[] = [
  { id: 'homework', name: 'Homework', is_visible: true },
  { id: 'exam', name: 'Exam', is_visible: true },
  { id: 'project', name: 'Project', is_visible: false },
]

type Extra = Partial<Omit<TaskListItem, keyof ScheduledItem | 'id' | 'title'>>

const create = (title: string, schedule: ScheduledItem, extra: Extra = {}): TaskListItem => ({
  id: title,
  title,
  category_id: 'homework',
  course: '',
  priority: 0,
  created_at: '2026-12-01T00:00:00+00:00',
  states: [],
  ...schedule,
  ...extra,
})

/** "2026-12-23" is all day, "2026-12-23T11:59" a time in Bangkok, and "" no date. */
function task(title: string, due = '', extra?: Extra) {
  const schedule = due.includes('T')
    ? createItem({ start_at: `${due}:00+07:00` })
    : due === ''
      ? createItem()
      : createAllDay(due)
  return create(title, schedule, extra)
}

function event(title: string, start: string, extra?: Extra, fields: Partial<ScheduledItem> = {}) {
  const schedule = start.includes('T')
    ? createItem({ start_at: `${start}:00+07:00`, end_at: `${start}:00+07:00`, ...fields })
    : createAllDay(start, fields)
  return create(title, { ...schedule, kind: 'event' }, { category_id: 'exam', ...extra })
}

const completedAt = (key: string, completed_at: string): OccurrenceState => ({
  ...completed(key),
  completed_at,
})

const getToDo = (
  items: readonly TaskListItem[],
  preferences: Partial<TaskPreferences> = {},
  now = NOW,
  timezone = BANGKOK,
) =>
  getToDoList(items, CATEGORIES, { ...DEFAULT_TASK_PREFERENCES, ...preferences }, now, timezone)
const getCompleted = (items: readonly TaskListItem[], filter: TaskFilter = NO_FILTER) =>
  getCompletedList(items, CATEGORIES, filter, BANGKOK)

const getGroups = ({ groups }: TaskList<TaskListItem>) =>
  groups.map(({ name, rows }) => [name, ...rows.map(({ item }) => item.title)])
const getTitles = ({ groups }: TaskList<TaskListItem>) =>
  groups.flatMap(({ rows }) => rows.map(({ item }) => item.title))

describe('groups by due date', () => {
  const getGroup = (due: string, now: string) =>
    getToDo([task('Essay', due)], {}, new Date(now)).groups.map(({ id }) => id)

  test.each<[string, DueGroup]>([
    ['2026-12-22', 'overdue'],
    ['2026-12-23T11:59', 'overdue'],
    ['2026-12-23T23:59', 'today'],
    ['2026-12-23', 'today'],
    ['2026-12-24', 'this-week'],
    ['2026-12-26', 'this-week'],
    ['2026-12-27', 'next-week'],
    ['2027-01-02', 'next-week'],
    ['2027-01-03', 'later'],
    ['', 'no-date'],
  ])('on Wednesday 23 December 2026 at 12:00, %s is in %s', (due, group) => {
    expect(getGroup(due, '2026-12-23T12:00:00+07:00')).toEqual([group])
  })

  test('on a Saturday nothing is left of this week', () => {
    const now = '2026-12-26T12:00:00+07:00'
    expect(getGroup('2026-12-26', now)).toEqual(['today'])
    expect(getGroup('2026-12-27', now)).toEqual(['next-week'])
    expect(getGroup('2027-01-02', now)).toEqual(['next-week'])
    expect(getGroup('2027-01-03', now)).toEqual(['later'])
  })

  test('in their order, without empty ones', () => {
    const list = getToDo([
      task('Read'),
      task('Slides', '2027-02-01'),
      task('Quiz', '2026-12-24'),
      task('Lab', '2026-12-20'),
      task('Essay', '2026-12-23'),
    ])
    expect(getGroups(list)).toEqual([
      ['Overdue', 'Lab'],
      ['Today', 'Essay'],
      ['This Week', 'Quiz'],
      ['Later', 'Slides'],
      ['No Date', 'Read'],
    ])
    expect(list.groups.map(({ rows }) => rows[0]?.isOverdue)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ])
    expect(getToDo([]).groups).toEqual([])
  })
})

test('a series shows what is open and the next one', () => {
  const series = create('Quiz', createAllDay('2026-12-08', { rrule: 'FREQ=WEEKLY;BYDAY=TU' }), {
    states: [completed('2026-12-15'), cancelled('2026-12-29')],
  })
  const list = getToDo([series])
  expect(list.groups.map(({ id, rows }) => [id, ...rows.map((row) => row.id)])).toEqual([
    ['overdue', 'Quiz 2026-12-08', 'Quiz 2026-12-22'],
    ['later', 'Quiz 2027-01-05'],
  ])
})

test('tasks of hidden calendars are counted apart', () => {
  const items = [
    task('a', '2026-12-22'),
    task('b', '2026-12-22', { category_id: 'project' }),
    task('c', '2026-12-23'),
    task('d', '2026-12-23', { category_id: 'project' }),
    // Its calendar has not arrived yet.
    task('e', '2026-12-23', { category_id: 'new' }),
    task('f', '2026-12-24'),
    task('g', '', { category_id: 'project' }),
  ]
  expect(getToDo(items).groups.map(({ id, counts }) => [id, counts])).toEqual([
    ['overdue', { shown: 1, hidden: 1 }],
    ['today', { shown: 2, hidden: 1 }],
    ['this-week', { shown: 1, hidden: 0 }],
    ['no-date', { shown: 0, hidden: 1 }],
  ])
  expect(getToDo(items).groups[0]?.rows.map(({ isHidden }) => isHidden)).toEqual([false, true])
  expect(getDueCounts(items, CATEGORIES, NOW, BANGKOK)).toEqual({ shown: 3, hidden: 2 })
})

describe('other groups', () => {
  test('calendars in their order, and unknown ones last', () => {
    const items = [
      task('a', '', { category_id: 'new' }),
      task('b', '', { category_id: 'project' }),
      task('c'),
    ]
    expect(getGroups(getToDo(items, { groupBy: 'category' }))).toEqual([
      ['Homework', 'c'],
      ['Project', 'b'],
      ['Other', 'a'],
    ])
  })

  test('courses by name, whatever their case and the spaces around them', () => {
    const items = [
      task('a'),
      task('b', '', { course: 'math ' }),
      task('c', '', { course: ' Math' }),
      task('d', '', { course: 'Biology' }),
      task('e', '', { course: '  ' }),
      task('f', '', { course: 'Math 2' }),
    ]
    const groups = [
      ['Biology', 'd'],
      ['Math', 'b', 'c'],
      ['Math 2', 'f'],
      ['No Course', 'a', 'e'],
    ]
    expect(getGroups(getToDo(items, { groupBy: 'course' }))).toEqual(groups)
    expect(getGroups(getToDo(items.toReversed(), { groupBy: 'course' }))).toEqual(groups)
  })

  test('none', () => {
    const items = [task('b', '2027-01-20'), task('a', '2026-12-01'), task('c')]
    expect(getGroups(getToDo(items, { groupBy: 'none' }))).toEqual([[null, 'a', 'b', 'c']])
  })
})

describe('sorting', () => {
  const sort = (
    items: readonly TaskListItem[],
    sortBy: TaskPreferences['sortBy'],
    isReversed = false,
  ) => getTitles(getToDo(items, { groupBy: 'none', sortBy, isReversed }))

  test('by due date, with all-day tasks at the end of their day', () => {
    const items = [
      task('none'),
      task('all day', '2026-12-24'),
      task('next midnight', '2026-12-25T00:00'),
      task('evening', '2026-12-24T23:59'),
      task('morning', '2026-12-24T08:00'),
    ]
    const dated = ['morning', 'evening', 'all day', 'next midnight']
    expect(sort(items, 'due-date')).toEqual([...dated, 'none'])
    expect(sort(items, 'due-date', true)).toEqual([...dated.toReversed(), 'none'])
  })

  test('by calendar', () => {
    const items = [
      task('a', '', { category_id: 'new' }),
      task('b', '', { category_id: 'project' }),
      task('c'),
    ]
    expect(sort(items, 'category')).toEqual(['c', 'b', 'a'])
    expect(sort(items, 'category', true)).toEqual(['b', 'c', 'a'])
  })

  test('by course', () => {
    const items = [
      task('a', '', { course: ' ' }),
      task('b', '', { course: 'math' }),
      task('c', '', { course: 'Biology' }),
    ]
    expect(sort(items, 'course')).toEqual(['c', 'b', 'a'])
    expect(sort(items, 'course', true)).toEqual(['b', 'c', 'a'])
  })

  test('by priority, high first', () => {
    const items = [0, 1, 3, 2].map((priority) => task(String(priority), '', { priority }))
    expect(sort(items, 'priority')).toEqual(['3', '2', '1', '0'])
    expect(sort(items, 'priority', true)).toEqual(['1', '2', '3', '0'])
  })

  test('by the date of creation', () => {
    const items = ['2026-12-03', '2026-12-01', '2026-12-02'].map((date) =>
      task(date.slice(-1), '', { created_at: `${date}T00:00:00+00:00` }),
    )
    expect(sort(items, 'created')).toEqual(['1', '2', '3'])
    expect(sort(items, 'created', true)).toEqual(['3', '2', '1'])
  })

  test('what is equal has the same order in both directions, whatever the order of the items', () => {
    const items = [
      { ...task('same'), id: 'y' },
      { ...task('same'), id: 'x' },
      task('Lab 10', '2026-12-24'),
      task('Lab 2', '2026-12-24'),
      task('Zoo', '2026-12-23'),
    ]
    for (const list of [items, items.toReversed()]) {
      for (const isReversed of [false, true]) {
        const { groups } = getToDo(list, { groupBy: 'none', sortBy: 'priority', isReversed })
        expect(groups[0]?.rows.map(({ item }) => item.id)).toEqual([
          'Zoo',
          'Lab 2',
          'Lab 10',
          'x',
          'y',
        ])
      }
    }
  })
})

describe('filter', () => {
  const items = [
    task('a', '2026-12-22', { course: 'Math', priority: 3 }),
    task('b', '2026-12-22', { course: 'math ', priority: 1 }),
    task('c', '2026-12-22', { course: 'Biology', category_id: 'project' }),
    task('d', '2026-12-22'),
  ]
  const filterBy = (filter: Partial<TaskFilter>) =>
    getToDo(items, { filter: { ...NO_FILTER, ...filter } })

  test('any of the values of one kind, and all kinds', () => {
    expect(getTitles(filterBy({ courses: ['math'] }))).toEqual(['a', 'b'])
    expect(getTitles(filterBy({ courses: ['math', 'biology'] }))).toEqual(['a', 'b', 'c'])
    expect(getTitles(filterBy({ courses: ['math'], priorities: [0, 1] }))).toEqual(['b'])
    expect(getTitles(filterBy({ courses: [''] }))).toEqual(['d'])
    expect(getTitles(filterBy({ categories: ['project'] }))).toEqual(['c'])
  })

  test('says how many it leaves out', () => {
    expect(filterBy({}).filteredOut).toBe(0)
    expect(filterBy({ priorities: [2] })).toMatchObject({ groups: [], filteredOut: 4 })
  })

  test('values that no longer exist do not count', () => {
    const old = { ...NO_FILTER, categories: ['deleted'], courses: ['history'] }
    expect(getActiveFilter(old, items, CATEGORIES)).toEqual(NO_FILTER)
    expect(getTitles(filterBy(old))).toHaveLength(4)
    expect(getTitles(filterBy({ courses: ['history', 'biology'] }))).toEqual(['c'])
  })

  test('the badge does not follow it, and Completed does', () => {
    const done = items.map((item) => ({ ...item, states: [completed('single')] }))
    expect(getTitles(getCompleted(done, { ...NO_FILTER, courses: ['math'] }))).toEqual(['a', 'b'])
    expect(getDueCounts(items, CATEGORIES, NOW, BANGKOK)).toEqual({ shown: 3, hidden: 1 })
  })

  test('offers the courses of tasks', () => {
    expect(getTaskCourses([...items, event('e', '2026-12-24', { course: 'Art' })])).toEqual([
      { key: 'biology', name: 'Biology' },
      { key: 'math', name: 'Math' },
      { key: '', name: 'No Course' },
    ])
  })
})

describe('completed', () => {
  test('the last one first, also without a date', () => {
    const items = [
      task('open', '2026-12-22'),
      task('first', '2026-12-22', { states: [completedAt('single', '2026-12-20T00:00:00+00:00')] }),
      task('undated', '', { states: [completedAt('single', '2026-12-22T10:00:00.5+07:00')] }),
      task('last', '2027-02-01', { states: [completedAt('single', '2026-12-22T04:00:00Z')] }),
    ]
    const list = getCompleted(items)
    expect(getGroups(list)).toEqual([[null, 'last', 'undated', 'first']])
    expect(getTitles(getToDo(items))).toEqual(['open'])
  })

  test('only occurrences that exist', () => {
    const series = create(
      'Quiz',
      createAllDay('2020-01-07', { rrule: 'FREQ=WEEKLY;BYDAY=TU;UNTIL=20261222' }),
      {
        states: [
          completedAt('2020-01-07', '2026-12-01T00:00:00Z'),
          completedAt('2026-12-15', '2026-12-15T00:00:00Z'),
          completedAt('2026-12-22', '2026-12-22T00:00:00Z'),
          // Not a Tuesday, after the end, and from before it was a series
          completed('2026-12-16'),
          completed('2026-12-29'),
          completed('single'),
          { ...completed('2026-12-08'), is_cancelled: true },
        ],
      },
    )
    expect(getCompleted([series]).groups[0]?.rows.map(({ id }) => id)).toEqual([
      'Quiz 2026-12-22',
      'Quiz 2026-12-15',
      'Quiz 2020-01-07',
    ])
  })

  test('counts hidden calendars apart, and events never', () => {
    const states = [completed('single')]
    const items = [
      task('a', '', { states }),
      task('b', '', { states, category_id: 'project' }),
      event('c', '2026-12-22', { states }),
    ]
    expect(getCompleted(items).groups.map(({ counts }) => counts)).toEqual([
      { shown: 1, hidden: 1 },
    ])
  })
})

describe('upcoming events', () => {
  const show = (items: readonly TaskListItem[], now = NOW) =>
    getToDo(items, { showsEvents: true }, now)

  test('only on request, and in no count', () => {
    const items = [task('Essay', '2026-12-23T18:00'), event('Exam', '2026-12-23T13:00')]
    expect(getGroups(getToDo(items))).toEqual([['Today', 'Essay']])
    expect(getGroups(show(items))).toEqual([['Today', 'Exam', 'Essay']])
    expect(show(items).groups[0]?.counts).toEqual({ shown: 1, hidden: 0 })
    expect(getDueCounts(items, CATEGORIES, NOW, BANGKOK)).toEqual({ shown: 1, hidden: 0 })
  })

  test('until they start, and an all-day one on its first day', () => {
    const items = [
      event('now', '2026-12-23T12:00'),
      event('soon', '2026-12-23T12:01'),
      event('today', '2026-12-23'),
      event('trip', '2026-12-22', {}, { end_date: '2026-12-25' }),
    ]
    expect(getTitles(show(items))).toEqual(['today', 'soon'])
    expect(getTitles(show(items, new Date('2026-12-23T12:01:00+07:00')))).toEqual(['today'])
    expect(getTitles(show(items, new Date('2026-12-24T00:00:00+07:00')))).toEqual([])
    // Back again
    expect(getTitles(show(items))).toEqual(['today', 'soon'])
  })

  test('of a series only the next one', () => {
    const daily = event('Class', '2026-12-01T09:00', {}, { rrule: 'FREQ=DAILY' })
    const getIds = (item: TaskListItem) =>
      show([item]).groups.flatMap(({ rows }) => rows.map(({ id }) => id))
    expect(getIds(daily)).toEqual(['Class 2026-12-24'])
    expect(getIds({ ...daily, states: [cancelled('2026-12-24')] })).toEqual(['Class 2026-12-25'])
    expect(getIds({ ...daily, rrule: 'FREQ=DAILY;UNTIL=20261223' })).toEqual([])
  })

  test('not those of hidden calendars, and those that the filter leaves out', () => {
    const items = [
      event('hidden', '2026-12-24', { category_id: 'project' }),
      event('exam', '2026-12-24', { priority: 3 }),
    ]
    expect(getTitles(show(items))).toEqual(['exam'])
    const filter = { ...NO_FILTER, priorities: [1] }
    expect(getToDo(items, { showsEvents: true, filter })).toMatchObject({
      groups: [],
      filteredOut: 1,
    })
  })
})

describe('while time passes', () => {
  test('a task moves when its time has come, and at midnight', () => {
    const items = [
      task('timed', '2026-12-23T12:30'),
      task('all day', '2026-12-23'),
      task('tomorrow', '2026-12-24'),
    ]
    const at = (time: string) => getGroups(getToDo(items, {}, new Date(`${time}+07:00`)))
    const before = [
      ['Today', 'timed', 'all day'],
      ['This Week', 'tomorrow'],
    ]
    expect(at('2026-12-23T12:00:00')).toEqual(before)
    expect(at('2026-12-23T12:30:00')).toEqual(before)
    expect(at('2026-12-23T12:30:01')).toEqual([
      ['Overdue', 'timed'],
      ['Today', 'all day'],
      ['This Week', 'tomorrow'],
    ])
    expect(at('2026-12-24T00:00:00')).toEqual([
      ['Overdue', 'timed', 'all day'],
      ['Today', 'tomorrow'],
    ])
    expect(at('2026-12-23T12:00:00')).toEqual(before)
  })

  test('a series gets its next one', () => {
    const items = [
      create('Log', createItem({ start_at: '2026-12-23T12:30:00+07:00', rrule: 'FREQ=DAILY' })),
    ]
    const at = (time: string) =>
      getToDo(items, {}, new Date(`${time}+07:00`)).groups.map(({ id, rows }) => [id, rows.length])
    expect(at('2026-12-23T12:30:00')).toEqual([['today', 1]])
    expect(at('2026-12-23T12:31:00')).toEqual([
      ['overdue', 1],
      ['this-week', 1],
    ])
    expect(at('2026-12-25T12:29:00')).toEqual([
      ['overdue', 2],
      ['today', 1],
    ])
  })

  test('only what changes is calculated again', () => {
    const items = [task('soon', '2026-12-23T12:01'), task('later', '2026-12-23T18:00')]
    const getOccurrences = (now: Date) =>
      new Map(
        getToDo(items, {}, now).groups.flatMap(({ rows }) =>
          rows.map(({ item, occurrence }) => [item.title, occurrence]),
        ),
      )
    const first = getOccurrences(NOW)
    const second = getOccurrences(new Date(NOW.getTime() + 2 * 60_000))
    expect(second.get('later')).toBe(first.get('later'))
    expect(second.get('soon')).not.toBe(first.get('soon'))
  })

  test('another timezone gives other groups', () => {
    const items = [task('Essay', '2026-12-24T08:00')]
    expect(getGroups(getToDo(items))).toEqual([['This Week', 'Essay']])
    // There, the task is due on 23 December at 17:00.
    const noon = new Date('2026-12-23T12:00:00-08:00')
    expect(getGroups(getToDo(items, {}, noon, 'America/Los_Angeles'))).toEqual([
      ['Today', 'Essay'],
    ])
  })
})

test('the date of a row', () => {
  const getText = (due: string, today = '2026-12-23') => {
    const time: OccurrenceTime | null =
      due === ''
        ? null
        : due.includes('T')
          ? { allDay: false, start: new Date(`${due}:00+07:00`), end: null }
          : { allDay: true, startDate: due, endDate: due }
    return getTaskDateText(time, today, BANGKOK)
  }
  expect(getText('')).toBe('')
  expect(getText('2026-12-23')).toBe('')
  expect(getText('2026-12-23T23:59')).toBe('23:59')
  expect(getText('2026-12-22')).toBe('Tue')
  expect(getText('2026-12-22T14:00')).toBe('Tue 14:00')
  expect(getText('2026-12-17')).toBe('Thu')
  expect(getText('2026-12-16')).toBe('Dec 16')
  expect(getText('2026-12-29')).toBe('Tue')
  expect(getText('2026-12-30')).toBe('Dec 30')
  expect(getText('2026-12-30T14:00')).toBe('Dec 30')
  expect(getText('2027-01-02')).toBe('Jan 2, 2027')
  expect(getText('2027-01-02', '2026-12-28')).toBe('Sat')
  expect(getText('2025-12-23')).toBe('Dec 23, 2025')
})

test('whether something differs from the defaults', () => {
  expect(isDefaultPreferences({ ...DEFAULT_TASK_PREFERENCES, filter: { ...NO_FILTER } })).toBe(true)
  const changes: Partial<TaskPreferences>[] = [
    { groupBy: 'none' },
    { sortBy: 'created' },
    { isReversed: true },
    { showsEvents: true },
    { filter: { ...NO_FILTER, priorities: [0] } },
  ]
  for (const change of changes) {
    expect(isDefaultPreferences({ ...DEFAULT_TASK_PREFERENCES, ...change })).toBe(false)
  }
})
