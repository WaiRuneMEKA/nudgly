import type { CalendarItem } from './calendarDays.ts'
import { formatMinutes, formatShortWeekday, getDayLabel, getMinutes } from './dateNames.ts'
import { getDueDate, getDueGroup, type DueGroup } from './dueDate.ts'
import {
  addDays,
  countDays,
  getLocalDate,
  getLocalMs,
  isLocalDate,
  toInstant,
  toLocalMs,
  type LocalDate,
} from './localTime.ts'
import {
  getOccurrencesByDate,
  getUndatedOccurrence,
  type Occurrence,
  type OccurrenceTime,
} from './recurrence.ts'
import { getToDoOccurrences, getUpcomingOccurrence } from './toDo.ts'

export interface TaskListItem extends CalendarItem {
  category_id: string
  course: string
  /** From 0, which is none, to 3 */
  priority: number
  created_at: string
}

/** A calendar. Lists of them are in the order in which the user has put them. */
export interface TaskCategory {
  id: string
  name: string
  is_visible: boolean
}

export const GROUPINGS = ['due-date', 'category', 'course', 'none'] as const
export type Grouping = (typeof GROUPINGS)[number]
export const SORTINGS = ['due-date', 'category', 'course', 'priority', 'created'] as const
export type Sorting = (typeof SORTINGS)[number]

/** Several values of one kind mean any of them. No values mean everything. */
export interface TaskFilter {
  categories: readonly string[]
  /** The keys of getTaskCourses(). An empty one means tasks without a course. */
  courses: readonly string[]
  priorities: readonly number[]
}

export interface TaskPreferences {
  groupBy: Grouping
  sortBy: Sorting
  /** Otherwise the next date, the first calendar, A, a high priority or the oldest item comes first. */
  isReversed: boolean
  filter: TaskFilter
  showsEvents: boolean
}

export const NO_FILTER: TaskFilter = { categories: [], courses: [], priorities: [] }
export const DEFAULT_TASK_PREFERENCES: TaskPreferences = {
  groupBy: 'due-date',
  sortBy: 'due-date',
  isReversed: false,
  filter: NO_FILTER,
  showsEvents: false,
}

export const isFilterActive = ({ categories, courses, priorities }: TaskFilter) =>
  categories.length + courses.length + priorities.length > 0

export const isDefaultPreferences = (preferences: TaskPreferences) =>
  preferences.groupBy === DEFAULT_TASK_PREFERENCES.groupBy &&
  preferences.sortBy === DEFAULT_TASK_PREFERENCES.sortBy &&
  !preferences.isReversed &&
  !preferences.showsEvents &&
  !isFilterActive(preferences.filter)

/** Of calendars that are switched on, and of those that are not. Events never count. */
export interface TaskCounts {
  shown: number
  hidden: number
}

export interface TaskRow<Item extends TaskListItem> {
  /** Unique in the list */
  id: string
  /** An event has no circle. */
  item: Item
  occurrence: Occurrence
  isOverdue: boolean
  /** Its calendar is switched off. */
  isHidden: boolean
}

export interface TaskGroup<Item extends TaskListItem> {
  /** A DueGroup, the id of a calendar or the key of a course */
  id: string
  /** Null when the list has no groups */
  name: string | null
  rows: TaskRow<Item>[]
  counts: TaskCounts
}

export interface TaskList<Item extends TaskListItem> {
  /** Without empty ones, so there are none when the list is empty. */
  groups: TaskGroup<Item>[]
  /** What of the filter counts, see getActiveFilter. */
  filter: TaskFilter
  /** How many rows the filter leaves out */
  filteredOut: number
}

const DUE_NAMES: readonly (readonly [DueGroup, string])[] = [
  ['overdue', 'Overdue'],
  ['today', 'Today'],
  ['this-week', 'This Week'],
  ['next-week', 'Next Week'],
  ['later', 'Later'],
  ['no-date', 'No Date'],
]
/** The group of items whose calendar has not arrived yet */
const NO_CATEGORY = 'other'

/** One that is kept is quicker than localeCompare. */
const collator = new Intl.Collator('en', { numeric: true })

/* Rows */

/** What the list knows of an occurrence, apart from what other items and calendars say. */
interface Entry {
  id: string
  item: TaskListItem
  occurrence: Occurrence
  group: DueGroup
  /** When it is due, in milliseconds. Infinity without a date. Slow, so only for lists, not the badge. */
  readonly due: number
  completed: number
}

function createEntry(
  item: TaskListItem,
  occurrence: Occurrence,
  group: DueGroup,
  timezone: string,
): Entry {
  const { key, time, completedAt } = occurrence
  let due: number | undefined
  return {
    id: `${item.id} ${key}`,
    item,
    occurrence,
    group,
    get due() {
      due ??= time === null ? Infinity : getDueMs(item, time, timezone)
      return due
    },
    completed: completedAt === null ? 0 : Date.parse(completedAt),
  }
}

/** An all-day task is due at the end of its day. An all-day event begins with its first day. */
function getDueMs({ kind }: TaskListItem, time: OccurrenceTime, timezone: string): number {
  if (!time.allDay) return time.start.getTime()
  if (kind === 'event') return toInstant(toLocalMs(time.startDate), timezone).getTime()
  return toInstant(toLocalMs(addDays(time.startDate, 1)), timezone).getTime() - 1
}

/** The entries of an item, and how long they stay as they are. */
interface KnownEntries {
  timezone: string
  today: LocalDate
  /** They count after this moment, */
  after: number
  /** and until this one. */
  until: number
  entries: readonly Entry[]
}

/**
 * Items are never changed in place, only replaced. With every minute, only those whose time has come are
 * calculated again, and at midnight all of them.
 */
const knownOpen = new WeakMap<TaskListItem, KnownEntries>()

/** The open occurrences of a task, or the next one of an event. */
function getOpenEntries(
  item: TaskListItem,
  now: Date,
  today: LocalDate,
  timezone: string,
): readonly Entry[] {
  const ms = now.getTime()
  const known = knownOpen.get(item)
  if (
    known?.today === today &&
    known.timezone === timezone &&
    ms > known.after &&
    ms <= known.until
  ) {
    return known.entries
  }

  let after = -Infinity
  let until = Infinity
  let occurrences: Occurrence[]
  if (item.kind === 'task') {
    occurrences = getToDoOccurrences(item, item.states, now, timezone)
    for (const { time } of occurrences) {
      if (time === null || time.allDay) continue
      const start = time.start.getTime()
      if (start < ms) after = Math.max(after, start)
      else until = Math.min(until, start)
    }
  } else {
    const next = getUpcomingOccurrence(item, item.states, now, timezone)
    occurrences = next ? [next] : []
    // The one before could have been the next one a moment ago.
    after = ms - 1
    if (next && !next.time.allDay) until = next.time.start.getTime() - 1
  }
  const entries = occurrences.map((occurrence) =>
    createEntry(item, occurrence, getDueGroup(occurrence, now, timezone), timezone),
  )
  knownOpen.set(item, { timezone, today, after, until, entries })
  return entries
}

const knownCompleted = new WeakMap<TaskListItem, { timezone: string; entries: readonly Entry[] }>()

/** The completed occurrences of a task that exist. A changed series can leave states without one. */
function getCompletedEntries(item: TaskListItem, timezone: string): readonly Entry[] {
  const known = knownCompleted.get(item)
  if (known?.timezone === timezone) return known.entries
  const entries = findCompleted(item).map((occurrence) =>
    createEntry(item, occurrence, 'completed', timezone),
  )
  knownCompleted.set(item, { timezone, entries })
  return entries
}

/** Completed dates of a series that are further apart are looked for one by one. */
const MAX_GAP_DAYS = 100

function findCompleted(item: TaskListItem): Occurrence[] {
  const { states } = item
  const isCompleted = ({ completedAt }: Occurrence) => completedAt !== null
  const completed = states.filter(({ completed_at }) => completed_at !== null)
  if (item.kind !== 'task' || completed.length === 0) return []
  const undated = getUndatedOccurrence(item, states)
  if (undated) return [undated].filter(isCompleted)
  if (item.rrule === null) {
    return getOccurrencesByDate(item, states, '0000-01-01', '9999-12-31').filter(isCompleted)
  }

  const dates = completed.map(({ occurrence_key }) => occurrence_key).filter(isLocalDate)
  const ranges: { from: LocalDate; to: LocalDate }[] = []
  for (const date of dates.sort()) {
    const last = ranges.at(-1)
    if (last && countDays(last.to, date) <= MAX_GAP_DAYS) last.to = date
    else ranges.push({ from: date, to: date })
  }
  return ranges.flatMap(({ from, to }) =>
    getOccurrencesByDate(item, completed, from, to).filter(isCompleted),
  )
}

/* Courses */

/** Case and spaces at the ends do not matter, and both spellings of the Thai vowel am are equal. */
const getCourseKey = (course: string) =>
  course === '' ? '' : course.normalize('NFKC').trim().toLowerCase()

export interface TaskCourse {
  key: string
  name: string
}

interface KnownCourses {
  /** By name, and "No Course" last */
  all: TaskCourse[]
  ranks: ReadonlyMap<string, number>
  /** Those that a task has */
  ofTasks: TaskCourse[]
}

/** A list is never changed in place. */
const knownCourses = new WeakMap<readonly TaskListItem[], KnownCourses>()

function getCourses(items: readonly TaskListItem[]): KnownCourses {
  const known = knownCourses.get(items)
  if (known) return known
  const names = new Map<string, string>()
  const ofTasks = new Set<string>()
  for (const { kind, course } of items) {
    const key = getCourseKey(course)
    if (kind === 'task') ofTasks.add(key)
    const name = key === '' ? 'No Course' : course.trim()
    const previous = names.get(key)
    // Of several spellings always the same one, whatever the order of the items
    if (previous === undefined || name < previous) names.set(key, name)
  }
  const all = [...names]
    .map(([key, name]) => ({ key, name }))
    .sort(
      (a, b) =>
        Number(a.key === '') - Number(b.key === '') ||
        collator.compare(a.name, b.name) ||
        (a.key < b.key ? -1 : 1),
    )
  const courses = {
    all,
    ranks: new Map(all.map(({ key }, rank) => [key, rank])),
    ofTasks: all.filter(({ key }) => ofTasks.has(key)),
  }
  knownCourses.set(items, courses)
  return courses
}

/** What the filter offers: the courses of all tasks by name, and "No Course" last if there are such. */
export const getTaskCourses = (items: readonly TaskListItem[]): readonly TaskCourse[] =>
  getCourses(items).ofTasks

/* Filter */

/**
 * The filter without calendars that were deleted and courses that no task has any more. They would leave
 * an empty list, and nothing in the menu would say why. Only for items that have been loaded.
 */
export function getActiveFilter(
  { categories: ids, courses, priorities }: TaskFilter,
  items: readonly TaskListItem[],
  categories: readonly TaskCategory[],
): TaskFilter {
  return {
    categories: ids.filter((id) => categories.some((category) => category.id === id)),
    courses: courses.filter((key) => getTaskCourses(items).some((course) => course.key === key)),
    priorities,
  }
}

function createFilter(filter: TaskFilter): (item: TaskListItem) => boolean {
  if (!isFilterActive(filter)) return () => true
  const { categories, courses, priorities } = filter
  return ({ category_id, course, priority }) =>
    (categories.length === 0 || categories.includes(category_id)) &&
    (courses.length === 0 || courses.includes(getCourseKey(course))) &&
    (priorities.length === 0 || priorities.includes(priority))
}

/* Lists */

const getHiddenIds = (categories: readonly TaskCategory[]) =>
  new Set(categories.filter(({ is_visible }) => !is_visible).map(({ id }) => id))

const compareNumbers = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0)

/** The same in both directions, so that the order never depends on the one of the items. */
const compareTies = (a: Entry, b: Entry) =>
  compareNumbers(a.due, b.due) ||
  collator.compare(a.item.title, b.item.title) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Null for what has no value, which comes last in both directions. */
function createSortValue(
  sortBy: Sorting,
  categories: readonly TaskCategory[],
  courses: KnownCourses,
): (entry: Entry) => number | null {
  switch (sortBy) {
    case 'due-date':
      return ({ due }) => (due === Infinity ? null : due)
    case 'category': {
      const ranks = new Map(categories.map(({ id }, rank) => [id, rank]))
      return ({ item }) => ranks.get(item.category_id) ?? null
    }
    case 'course':
      return ({ item }) => {
        const key = getCourseKey(item.course)
        return key === '' ? null : (courses.ranks.get(key) ?? null)
      }
    case 'priority':
      return ({ item }) => (item.priority === 0 ? null : -item.priority)
    case 'created':
      return ({ item }) => Date.parse(item.created_at)
  }
}

function sortEntries(
  entries: Entry[],
  getValue: (entry: Entry) => number | null,
  isReversed: boolean,
): Entry[] {
  const direction = isReversed ? -1 : 1
  return entries
    .map((entry) => ({ entry, value: getValue(entry) }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) {
        return Number(a.value === null) - Number(b.value === null) || compareTies(a.entry, b.entry)
      }
      return direction * compareNumbers(a.value, b.value) || compareTies(a.entry, b.entry)
    })
    .map(({ entry }) => entry)
}

/** The names of all groups that there can be, in their order. */
function getGroupNames(
  groupBy: Grouping,
  categories: readonly TaskCategory[],
  courses: KnownCourses,
): readonly (readonly [string, string | null])[] {
  switch (groupBy) {
    case 'due-date':
      return DUE_NAMES
    case 'category':
      return [...categories.map(({ id, name }) => [id, name] as const), [NO_CATEGORY, 'Other']]
    case 'course':
      return courses.all.map(({ key, name }) => [key, name])
    case 'none':
      return [['all', null]]
  }
}

function createGroupId(
  groupBy: Grouping,
  categories: readonly TaskCategory[],
): (entry: Entry) => string {
  switch (groupBy) {
    case 'due-date':
      return ({ group }) => group
    case 'category': {
      const ids = new Set(categories.map(({ id }) => id))
      return ({ item }) => (ids.has(item.category_id) ? item.category_id : NO_CATEGORY)
    }
    case 'course':
      return ({ item }) => getCourseKey(item.course)
    case 'none':
      return () => 'all'
  }
}

/** Puts sorted entries into their groups. */
function groupEntries<Item extends TaskListItem>(
  entries: readonly Entry[],
  names: readonly (readonly [string, string | null])[],
  getGroupId: (entry: Entry) => string,
  hiddenIds: ReadonlySet<string>,
): TaskGroup<Item>[] {
  const groups = new Map(
    names.map(([id, name]): [string, TaskGroup<Item>] => [
      id,
      { id, name, rows: [], counts: { shown: 0, hidden: 0 } },
    ]),
  )
  for (const entry of entries) {
    const group = groups.get(getGroupId(entry))
    if (!group) continue
    const { id, item, occurrence } = entry
    const isHidden = hiddenIds.has(item.category_id)
    group.rows.push({
      id,
      // It comes from the list of the caller.
      item: item as Item,
      occurrence,
      isOverdue: entry.group === 'overdue',
      isHidden,
    })
    if (item.kind === 'task') group.counts[isHidden ? 'hidden' : 'shown']++
  }
  return [...groups.values()].filter(({ rows }) => rows.length > 0)
}

/**
 * The open tasks, and on request the events that have not started yet. The items are those of all
 * calendars. The timezone is the one of the screen.
 */
export function getToDoList<Item extends TaskListItem>(
  items: readonly Item[],
  categories: readonly TaskCategory[],
  { groupBy, sortBy, isReversed, filter: wanted, showsEvents }: TaskPreferences,
  now: Date,
  timezone: string,
): TaskList<Item> {
  const today = getLocalDate(now, timezone)
  const hiddenIds = getHiddenIds(categories)
  const filter = getActiveFilter(wanted, items, categories)
  const matches = createFilter(filter)
  const found: Entry[] = []
  let filteredOut = 0
  for (const item of items) {
    if (item.kind === 'event' && (!showsEvents || hiddenIds.has(item.category_id))) continue
    const entries = getOpenEntries(item, now, today, timezone)
    if (entries.length === 0) continue
    if (matches(item)) found.push(...entries)
    else filteredOut += entries.length
  }
  const courses = getCourses(items)
  return {
    groups: groupEntries(
      sortEntries(found, createSortValue(sortBy, categories, courses), isReversed),
      getGroupNames(groupBy, categories, courses),
      createGroupId(groupBy, categories),
      hiddenIds,
    ),
    filter,
    filteredOut,
  }
}

/** Every completed task, the last one first, in one group without a name. */
export function getCompletedList<Item extends TaskListItem>(
  items: readonly Item[],
  categories: readonly TaskCategory[],
  wanted: TaskFilter,
  timezone: string,
): TaskList<Item> {
  const filter = getActiveFilter(wanted, items, categories)
  const matches = createFilter(filter)
  const found: Entry[] = []
  let filteredOut = 0
  for (const item of items) {
    const entries = getCompletedEntries(item, timezone)
    if (entries.length === 0) continue
    if (matches(item)) for (const entry of entries) found.push(entry)
    else filteredOut += entries.length
  }
  found.sort((a, b) => compareNumbers(b.completed, a.completed) || compareTies(a, b))
  return {
    groups: groupEntries(found, [['all', null]], () => 'all', getHiddenIds(categories)),
    filter,
    filteredOut,
  }
}

/** The badge: how many tasks are overdue or due today, whatever the filter says. */
export function getDueCounts(
  items: readonly TaskListItem[],
  categories: readonly TaskCategory[],
  now: Date,
  timezone: string,
): TaskCounts {
  const today = getLocalDate(now, timezone)
  const hiddenIds = getHiddenIds(categories)
  const counts = { shown: 0, hidden: 0 }
  for (const item of items) {
    if (item.kind !== 'task') continue
    for (const { group } of getOpenEntries(item, now, today, timezone)) {
      if (group !== 'overdue' && group !== 'today') continue
      counts[hiddenIds.has(item.category_id) ? 'hidden' : 'shown']++
    }
  }
  return counts
}

/**
 * The date at the right of a row: "23:59", "Tue", "Tue 14:00" or "Dec 30", with the year when it is
 * another one. Empty for today without a time, and without a date.
 */
export function getTaskDateText(
  time: OccurrenceTime | null,
  today: LocalDate,
  timezone: string,
): string {
  if (time === null) return ''
  const date = getDueDate(time, timezone)
  const days = countDays(today, date)
  if (Math.abs(days) > 6) return getDayLabel(date, today)
  const parts = days === 0 ? [] : [formatShortWeekday(date)]
  if (!time.allDay) parts.push(formatMinutes(getMinutes(getLocalMs(time.start, timezone))))
  return parts.join(' ')
}
