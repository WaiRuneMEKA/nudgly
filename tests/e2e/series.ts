// What the functions of the database do with items and with the occurrences of a series, for the mocked
// Supabase. tests/db/mock.test.ts compares both.
import { addDays, isLocalDate, type LocalDate } from '../../shared/localTime.ts'
import { getOccurrencesByDate, SINGLE_KEY } from '../../shared/recurrence.ts'
import { getStartDate } from '../../shared/repeatChoices.ts'
import { parseRepeatRule } from '../../shared/repeatRule.ts'
import { createItemRow, type ItemRow, type StateRow, type Tables } from './sampleData.ts'

const LAST_DATE = '2199-12-31'
const getPattern = (rrule: string | null) => rrule?.replace(/;UNTIL=.*$/, '') ?? null
const getFirstDate = (item: ItemRow) => getStartDate(item) ?? ''
const getFirstKey = (item: ItemRow) => (item.rrule === null ? SINGLE_KEY : getFirstDate(item))

/** The dates of a series, also the cancelled ones. */
const listDates = (item: ItemRow, from: LocalDate, to: LocalDate) =>
  getOccurrencesByDate({ ...item, deleted_at: null }, [], from, to).map(({ key }) => key)
const isDateOf = (item: ItemRow, date: string) =>
  isLocalDate(date) && listDates(item, date, date).length > 0

/** The same day of the month, so many months later. Null where there is no such day. */
function addMonths(date: LocalDate, months: number): LocalDate | null {
  const [year = 0, month = 0] = date.split('-').map(Number)
  const index = year * 12 + month - 1 + months
  const text = [
    String(Math.floor(index / 12)).padStart(4, '0'),
    String((index % 12) + 1).padStart(2, '0'),
    date.slice(8),
  ].join('-')
  return isLocalDate(text) ? text : null
}
const countMonths = (from: LocalDate, to: LocalDate) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
  Number(to.slice(5, 7)) -
  Number(from.slice(5, 7))

/** As private.move_states. The first item is the one from before the change. */
function moveStates(tables: Tables, from: ItemRow, fromKey: string, to: ItemRow) {
  const first = getFirstDate(to)
  const isMeant = ({ item_id, occurrence_key: key }: StateRow) =>
    item_id === from.id &&
    (fromKey === SINGLE_KEY || key === SINGLE_KEY ? key === fromKey : key >= fromKey)
  const states = tables.occurrence_states.filter(isMeant)
  const keys = new Map([[fromKey, getFirstKey(to)]])
  const [oldPattern, newPattern] = [getPattern(from.rrule), getPattern(to.rrule)]
  const others = states
    .map((state) => state.occurrence_key)
    .filter((key) => key !== fromKey)
    .sort()
  const last = others.at(-1)
  if (last !== undefined && oldPattern !== null && newPattern !== null) {
    // It does not matter where the weeks start.
    const getShape = (pattern: string) => {
      const [start = '', weekdays = ''] = pattern.replace(/;WKST=..$/, '').split('BYDAY=')
      return `${start} ${weekdays.length}`
    }
    if (oldPattern === newPattern && /^FREQ=(MONTHLY|YEARLY)$/.test(newPattern)) {
      for (const key of others) {
        const date = addMonths(first, countMonths(fromKey, key))
        if (date !== null && date <= LAST_DATE && isDateOf(from, key) && isDateOf(to, date)) {
          keys.set(key, date)
        }
      }
    } else if (getShape(oldPattern) === getShape(newPattern)) {
      const after = listDates(to, first, addDays(first, 28 + (Date.parse(last) - Date.parse(fromKey)) / 864e5))
      for (const [index, key] of listDates(from, fromKey, last).entries()) {
        const date = after[index]
        if (index > 0 && date !== undefined) keys.set(key, date)
      }
    } else {
      for (const key of others) {
        if (key !== first && isDateOf(from, key) && isDateOf(to, key)) keys.set(key, key)
      }
    }
  }
  const moved = states.flatMap((state): StateRow[] => {
    const key = keys.get(state.occurrence_key)
    if (key === undefined) return []
    const wasCancelled = state.is_cancelled
    const is_cancelled = wasCancelled && to.rrule !== null
    const completed_at =
      to.kind === 'task' && !(wasCancelled && to.rrule === null) ? state.completed_at : null
    return completed_at !== null || is_cancelled
      ? [{ item_id: to.id, occurrence_key: key, completed_at, is_cancelled }]
      : []
  })
  tables.occurrence_states = [
    ...tables.occurrence_states.filter((state) =>
      from.id === to.id ? state.item_id !== from.id : !states.includes(state),
    ),
    ...moved,
  ]
}

/** With the item from before. Another end alone keeps every state. */
function moveSavedStates(tables: Tables, before: ItemRow, after: ItemRow) {
  if (
    getPattern(before.rrule) !== getPattern(after.rrule) ||
    before.kind !== after.kind ||
    (after.rrule !== null && getFirstDate(before) !== getFirstDate(after))
  ) {
    moveStates(tables, before, getFirstKey(before), after)
  }
}

const findState = (tables: Tables, item: ItemRow, key: string) =>
  tables.occurrence_states.find(
    (state) => state.item_id === item.id && state.occurrence_key === key,
  )

/** The code of the error, or null when the item has the occurrence. */
export function checkOccurrence(tables: Tables, item: ItemRow, key: string): string | null {
  if (item.rrule === null ? key !== SINGLE_KEY : !isDateOf(item, key)) return '22023'
  return findState(tables, item, key)?.is_cancelled === true ? 'PT404' : null
}

/** How the database marks a row as changed. Without a new rev when that does not matter for alerts. */
type Touch = (item: ItemRow, raisesRev?: boolean) => void

const hasOccurrenceUntil = (tables: Tables, item: ItemRow, to: LocalDate, except?: string) =>
  listDates(item, getFirstDate(item), to).some(
    (key) => key !== except && findState(tables, item, key)?.is_cancelled !== true,
  )

const getEnd = ({ rrule }: ItemRow) => {
  const [, year, month, day] = /;UNTIL=(\d{4})(\d\d)(\d\d)$/.exec(rrule ?? '') ?? []
  return year === undefined ? null : [year, month, day].join('-')
}

function cancel(tables: Tables, item: ItemRow, key: string, touch: Touch) {
  const end = getEnd(item)
  touch(item)
  if (end !== null && !hasOccurrenceUntil(tables, item, end, key)) {
    item.deleted_at = '2026-12-23T05:00:00+00:00'
    return
  }
  const state = findState(tables, item, key)
  if (state) state.is_cancelled = true
  else {
    tables.occurrence_states.push({
      item_id: item.id,
      occurrence_key: key,
      completed_at: null,
      is_cancelled: true,
    })
  }
}

function endBefore(item: ItemRow, key: string, touch: Touch) {
  item.rrule = `${getPattern(item.rrule) ?? ''};UNTIL=${addDays(key, -1).replaceAll('-', '')}`
  touch(item)
}

export function deleteOccurrence(
  tables: Tables,
  item: ItemRow,
  key: string,
  scope: string,
  touch: Touch,
) {
  if (scope === 'this_only') cancel(tables, item, key, touch)
  else if (hasOccurrenceUntil(tables, item, addDays(key, -1))) endBefore(item, key, touch)
  else {
    item.deleted_at = '2026-12-23T05:00:00+00:00'
    touch(item)
  }
}

export function restoreOccurrence(tables: Tables, item: ItemRow, key: string, touch: Touch) {
  const state = findState(tables, item, key)
  if (state?.is_cancelled !== true) return
  state.is_cancelled = false
  if (state.completed_at === null) {
    tables.occurrence_states = tables.occurrence_states.filter((other) => other !== state)
  }
  touch(item)
}

/** Gives the item that has the occurrence now. The caller saves its alerts. */
export function editOccurrence(
  tables: Tables,
  item: ItemRow,
  key: string,
  scope: string,
  fields: Partial<ItemRow>,
  newId: string,
  touch: Touch,
): ItemRow {
  const before = { ...item }
  const created: ItemRow = { ...item, ...fields, id: newId, rev: 1 }
  if (scope === 'this_only') {
    created.rrule = null
    const completed_at = findState(tables, item, key)?.completed_at ?? null
    tables.items.push(created)
    cancel(tables, item, key, touch)
    created.created_at = item.rev_changed_at
    if (completed_at !== null && created.kind === 'task') {
      tables.occurrence_states.push({
        item_id: newId,
        occurrence_key: SINGLE_KEY,
        completed_at,
        is_cancelled: false,
      })
    }
    return created
  }
  const isWhole = !hasOccurrenceUntil(tables, item, addDays(key, -1))
  if (isWhole) {
    Object.assign(item, fields)
    touch(item)
  } else {
    endBefore(item, key, touch)
    // The time of the transaction
    created.created_at = item.rev_changed_at
    tables.items.push(created)
  }
  const target = isWhole ? item : created
  moveStates(tables, before, key, target)
  return target
}

/* Whole items */

export type SavePayload = Partial<ItemRow> & {
  id: string
  expected_rev?: number
  expected_updated_at?: string
  reminders?: object[]
}

/**
 * The code of the error when the constraints refuse the rule of an item, or when an alert does not fit its
 * schedule. They do not check anything else here.
 */
export function checkItem(item: ItemRow, reminders: readonly object[]): string | null {
  const first = getStartDate(item)
  if (item.rrule !== null) {
    const isValid = first !== null && parseRepeatRule(item.rrule) !== null && isDateOf(item, first)
    if (!isValid) return '23514'
  }
  const fits = (reminders as { type: string }[]).every(({ type }) => {
    if (type === 'relative') return item.start_at !== null
    return type === 'all_day' ? item.all_day : item.rrule === null
  })
  return fits ? null : '23514'
}

export function saveReminders(
  tables: Tables,
  itemId: string,
  reminders: readonly object[],
  getNextId: () => string,
) {
  tables.reminders = [
    ...tables.reminders.filter(({ item_id }) => item_id !== itemId),
    ...reminders.map((reminder) => ({ ...reminder, id: getNextId(), item_id: itemId })),
  ]
}

/** The other columns only change updated_at. */
const REV_COLUMNS = [
  'title',
  'category_id',
  'all_day',
  'start_at',
  'end_at',
  'start_date',
  'end_date',
  'timezone',
  'rrule',
] as const satisfies (keyof ItemRow)[]

/** The database compares moments, not how they are written. */
const isSameValue = (a: unknown, b: unknown) =>
  a === b ||
  [a, b].every((value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value)) &&
    Date.parse(String(a)) === Date.parse(String(b))

const getReminderText = (reminders: object[]) =>
  reminders
    .map((reminder) =>
      ['type', 'minutes_before', 'days_before', 'at_time', 'remind_at']
        .map((column) => String((reminder as Record<string, unknown>)[column]))
        .join(' '),
    )
    .sort()
    .join()

/** As save_item. Gives the item, or the code of the error. */
export function saveItem(
  tables: Tables,
  payload: SavePayload,
  touch: Touch,
  getNextId: () => string,
): ItemRow | string {
  const { id, expected_rev, expected_updated_at, reminders, ...fields } = payload
  const stored = tables.items.find((item) => item.id === id)
  if (expected_rev !== undefined) {
    if (!stored) return 'PT404'
    const isOld = expected_updated_at !== undefined && stored.updated_at !== expected_updated_at
    if (stored.rev !== expected_rev || isOld) return 'PT409'
    if (stored.deleted_at !== null) return 'PT404'
  }
  // Fields that are left out stay as they are.
  const base = expected_rev === undefined ? createItemRow(id) : (stored ?? createItemRow(id))
  const categoryId = fields.category_id ?? base.category_id
  const category = tables.categories.find((other) => other.id === categoryId)
  if (!category) return 'PT404'
  const item: ItemRow = { ...base, ...fields, kind: category.kind }
  const before = tables.reminders.filter(({ item_id }) => item_id === id)
  const refused = checkItem(item, reminders ?? (expected_rev === undefined ? [] : before))
  if (refused !== null) return refused
  if (expected_rev === undefined && stored) return '23505'

  if (stored) {
    const raisesRev =
      REV_COLUMNS.some((column) => !isSameValue(item[column], stored[column])) ||
      (reminders !== undefined && getReminderText(reminders) !== getReminderText(before))
    touch(item, raisesRev)
  }
  tables.items = [...tables.items.filter((other) => other !== stored), item]
  if (stored) moveSavedStates(tables, stored, item)
  if (reminders) saveReminders(tables, id, reminders, getNextId)
  return item
}
