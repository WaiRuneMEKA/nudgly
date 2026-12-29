// The mocked Supabase of the browser tests has to do with a series what the database does.
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { addDays } from '../../shared/localTime'
import type { Json } from '../../src/lib/database.types'
import { createAppClient } from '../../src/lib/supabase'
import { createCategoryRow, createItemRow, type ItemRow, type Tables } from '../e2e/sampleData'
import {
  checkItem,
  checkOccurrence,
  deleteOccurrence,
  editOccurrence,
  restoreOccurrence,
  saveItem,
  type SavePayload,
} from '../e2e/series'

const status = JSON.parse(
  execFileSync('npx', ['supabase', 'status', '--output', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as Record<'API_URL' | 'PUBLISHABLE_KEY' | 'SECRET_KEY', string>
if (new URL(status.API_URL).hostname !== '127.0.0.1') throw new Error('Not the local stack')

const admin = createClient(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } })
const client = createAppClient({
  supabaseUrl: status.API_URL,
  supabaseKey: status.PUBLISHABLE_KEY,
  vapidPublicKey: '',
})
let userId = ''
let categoryId = ''
let eventCategoryId = ''

beforeAll(async () => {
  const credentials = { email: `${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() }
  const { data, error } = await admin.auth.admin.createUser({ ...credentials, email_confirm: true })
  if (error) throw error
  userId = data.user.id
  await client.auth.signInWithPassword(credentials)
  await client.rpc('bootstrap_user')
  const categories = await client.from('categories').select('id, kind')
  categoryId = categories.data?.find(({ kind }) => kind === 'task')?.id ?? ''
  eventCategoryId = categories.data?.find(({ kind }) => kind === 'event')?.id ?? ''
})

afterAll(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId)
})

const TIME = '2026-12-01T08:00:00+00:00'
const RULES = [
  ['2026-12-28', 'FREQ=DAILY'],
  ['2026-12-28', 'FREQ=WEEKLY;BYDAY=MO,WE'],
  ['2026-12-28', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU'],
  ['2027-01-01', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH'],
  ['2026-10-31', 'FREQ=MONTHLY'],
  ['2024-02-29', 'FREQ=YEARLY'],
  ['2026-12-28', 'FREQ=DAILY;UNTIL=20261230'],
] as const
/** What an edit does to the date and the rule */
const CHANGES = [
  [0, null],
  [1, null],
  [-1, 'FREQ=DAILY'],
  [2, 'FREQ=MONTHLY'],
  [0, 'FREQ=DAILY;UNTIL=20351231'],
  [0, 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU,WE,TH,FR,SA,SU;WKST=TU'],
] as const

const toDay = (date: string, rrule: string | null) => ({
  all_day: true,
  start_at: null,
  end_at: null,
  start_date: date,
  end_date: date,
  rrule,
})

/** The rule for a start so many days later, whose weekday it must have, and which is not after the end */
function moveRule(rrule: string, date: string, days: number) {
  const codes = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
  const start = addDays(date, days).replaceAll('-', '')
  return rrule
    .replace(/BYDAY=([A-Z,]+)/, (_, list: string) => {
      const moved = list.split(',').map((code) => (codes.indexOf(code) + days + 7) % 7)
      return `BYDAY=${moved
        .sort()
        .map((index) => codes[index] ?? '')
        .join()}`
    })
    .replace(/UNTIL=(\d+)/, (_, end: string) => `UNTIL=${end < start ? start : end}`)
}

const toText = (items: ItemRow[], states: Tables['occurrence_states'], first: string) =>
  items
    .map(({ id, rrule, start_date, deleted_at }) => [
      id === first ? 'old' : 'new',
      rrule,
      start_date,
      deleted_at !== null,
      states
        .filter(({ item_id }) => item_id === id)
        .map((state) =>
          [state.occurrence_key, state.completed_at !== null, state.is_cancelled].join(),
        )
        .sort(),
    ])
    .sort((a, b) => String(b[0]).localeCompare(String(a[0])))

test.each(RULES)('from %s %s', { timeout: 60_000 }, async (start, rrule) => {
  const cases = [0, 1, 2].flatMap((index) => [
    ...(['this_only', 'all_future'] as const).flatMap((scope) => [
      ...CHANGES.map((change) => ({ index, scope, change })),
      { index, scope, change: null },
    ]),
  ])
  for (const { index, scope, change } of cases) {
    const id = crypto.randomUUID()
    const newId = crypto.randomUUID()
    const row: ItemRow = {
      ...createItemRow(id),
      kind: 'task',
      category_id: categoryId,
      title: 'x',
      ...toDay(start, rrule),
    }
    const tables = {
      items: [{ ...row }],
      occurrence_states: [],
      reminders: [],
      categories: [{ ...createCategoryRow(categoryId), kind: 'task' }],
      user_settings: [],
    } as Tables
    const { category_id, title } = row
    const payload = { id, category_id, title, ...toDay(start, rrule) }
    expect((await client.rpc('save_item', { payload })).error).toBeNull()

    // The first six occurrences, of which some are completed and one is cancelled
    const keys: string[] = []
    const limit = rrule === 'FREQ=YEARLY' ? 9000 : 200
    for (let day = 0; day < limit && keys.length < 6; day++) {
      const key = addDays(start, day)
      if (checkOccurrence(tables, row, key) === null) keys.push(key)
    }
    const states = keys.flatMap((key, number) =>
      number === 0 || number === 3
        ? []
        : [{ item_id: id, occurrence_key: key, completed_at: TIME, is_cancelled: number === 4 }],
    )
    tables.occurrence_states = states.map((state) => ({ ...state }))
    if (states.length > 0) {
      expect((await client.from('occurrence_states').insert(states)).error).toBeNull()
    }
    const key = keys[index] ?? ''
    const readRev = async () => {
      const { data } = await client.from('items').select('rev').eq('id', id).single()
      return (data)?.rev ?? 0
    }
    const compare = async (what: string) => {
      const items = await client.from('items').select('*').in('id', [id, newId])
      const all = await client.from('occurrence_states').select('*').in('item_id', [id, newId])
      expect(toText(tables.items, tables.occurrence_states, id), what).toEqual(
        toText(items.data as ItemRow[], all.data as Tables['occurrence_states'], id),
      )
    }
    const what = `${rrule} ${key} ${scope} ${String(change)}`
    const [item] = tables.items
    if (!item) throw new Error('No item')
    const touch = () => undefined
    const base = { p_item_id: id, p_key: key, p_expected_rev: await readRev() }
    if (change) {
      const [days, given] = change
      const rule = scope === 'this_only' ? null : (given ?? moveRule(rrule, key, days))
      const fields = { category_id, title, ...toDay(addDays(key, days), rule) }
      const { error } = await client.rpc('edit_occurrence', {
        ...base,
        p_scope: scope,
        p_new_id: newId,
        payload: fields,
      })
      expect(error, what).toBeNull()
      editOccurrence(tables, item, key, scope, fields, newId, touch)
      await compare(what)
      continue
    }
    const { error } = await client.rpc('delete_occurrence', { ...base, p_scope: scope })
    expect(error, what).toBeNull()
    deleteOccurrence(tables, item, key, scope, touch)
    await compare(what)
    if (item.deleted_at !== null) continue
    if (scope === 'this_only') {
      const again = { ...base, p_expected_rev: await readRev() }
      expect((await client.rpc('restore_occurrence', again)).error, what).toBeNull()
      restoreOccurrence(tables, item, key, touch)
      await compare(`${what}, restored`)
    }
    // Saving all of the series on another day
    const next = toDay(addDays(start, 1), moveRule(rrule, start, 1))
    if (next.rrule?.includes('UNTIL') === true) continue
    const saved = { id, expected_rev: await readRev(), ...next }
    expect((await client.rpc('save_item', { payload: saved })).error, what).toBeNull()
    expect(saveItem(tables, { id, ...next, expected_rev: item.rev }, touch, () => ''), what).toBeTypeOf(
      'object',
    )
    await compare(`${what}, saved`)
  }
})

const RELATIVE = { type: 'relative', minutes_before: 10 }
const ALL_DAY = { type: 'all_day', days_before: 1, at_time: '09:00:00' }
const FIXED = { type: 'absolute', remind_at: '2026-12-27T02:00:00+00:00' }
const TIMED = { all_day: false, start_date: null, end_date: null, start_at: '2026-12-28T02:00:00+00:00' }

/** What a payload that leaves fields out changes, one after the other, and the code when it is refused */
const PAYLOADS: [object, string | null][] = [
  [{ title: 'Only the title' }, null],
  [{ notes: 'Only the notes' }, null],
  [{}, null],
  [{ rrule: 'FREQ=DAILY;UNTIL=20270110' }, null],
  [{ rrule: 'FREQ=WEEKLY;BYDAY=TU' }, '23514'],
  [{ rrule: 'FREQ=HOURLY' }, '23514'],
  [{ rrule: 'FREQ=DAILY;UNTIL=20261227' }, '23514'],
  [{ rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=SU' }, '23514'],
  [{ reminders: [FIXED] }, '23514'],
  [{ reminders: [RELATIVE] }, '23514'],
  [{ reminders: [ALL_DAY] }, null],
  [{ title: 'The alerts stay' }, null],
  [TIMED, '23514'],
  [{ ...TIMED, reminders: [RELATIVE] }, null],
  [{ start_at: '2026-12-29T03:00:00+00:00' }, null],
  [{ rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;WKST=TH' }, null],
  [{ rrule: null }, null],
  [{ reminders: [FIXED] }, null],
  [{ rrule: 'FREQ=DAILY' }, '23514'],
  [{ rrule: 'FREQ=DAILY', reminders: [] }, null],
  [{ category_id: 'event', end_at: '2026-12-29T04:00:00+00:00' }, null],
  [{ category_id: crypto.randomUUID() }, 'PT404'],
  [{ rrule: null, title: 'No repeats' }, null],
  [{ category_id: 'task', end_at: null }, null],
  [{ start_at: null }, null],
  [{ rrule: 'FREQ=DAILY' }, '23514'],
]

test('save_item with some of the fields', { timeout: 60_000 }, async () => {
  const id = crypto.randomUUID()
  let changes = 0
  const tables = {
    items: [],
    occurrence_states: [],
    reminders: [],
    categories: [
      { ...createCategoryRow(categoryId), kind: 'task' },
      { ...createCategoryRow(eventCategoryId), kind: 'event' },
    ],
    user_settings: [],
  } as Tables
  const touch = (item: ItemRow, raisesRev = true) => {
    if (raisesRev) item.rev++
  }
  const save = async (payload: SavePayload) => {
    const saved = saveItem(tables, { ...payload }, touch, () => String(++changes))
    const { error } = await client.rpc('save_item', { payload: { ...payload } as unknown as Json })
    return [typeof saved === 'string' ? saved : null, error?.code ?? null]
  }
  /** Without what only the database knows. A time is a moment, however it is written. */
  const toFields = (row: object | null | undefined) =>
    Object.entries(row ?? {})
      .filter(([name]) => !/^(id|item_id|user_id|rev.*|jobs_.*|created_at|updated_at)$/.test(name))
      .map(([name, value]) =>
        name.endsWith('_at') && typeof value === 'string'
          ? `${name}: ${new Date(value).toISOString()}`
          : `${name}: ${String(value)}`,
      )
      .sort()
  const read = async () => {
    const { data } = await client.from('items').select('*').eq('id', id).single()
    return data
  }
  const compare = async (what: string) => {
    const item = await read()
    expect(toFields(tables.items[0]), what).toEqual(toFields(item))
    const states = await client.from('occurrence_states').select('*').eq('item_id', id)
    expect(tables.occurrence_states.map(toFields).sort(), what).toEqual(
      (states.data ?? []).map(toFields).sort(),
    )
    const reminders = await client.from('reminders').select('*').eq('item_id', id)
    const toAlerts = (rows: object[]) =>
      rows.map((row) => toFields(row).filter((text) => !/: (null|undefined)$/.test(text))).sort()
    expect(toAlerts(tables.reminders), what).toEqual(toAlerts(reminders.data ?? []))
    return item?.rev ?? 0
  }

  // Everything else gets its default.
  const start = { all_day: true, start_date: '2026-12-28', end_date: '2026-12-28' }
  const fields = { category_id: categoryId, title: 'x', ...start, rrule: 'FREQ=DAILY' }
  expect(await save({ id, ...fields, rrule: 'FREQ=WEEKLY;BYDAY=TU' })).toEqual(['23514', '23514'])
  expect(await save({ id, ...fields })).toEqual([null, null])
  let rev = await compare('created')
  expect(await save({ id, ...fields })).toEqual(['23505', '23505'])
  const states = ['2026-12-28', '2026-12-29', '2026-12-31'].map((occurrence_key, index) => ({
    item_id: id,
    occurrence_key,
    completed_at: TIME,
    is_cancelled: index === 1,
  }))
  tables.occurrence_states = states.map((state) => ({ ...state }))
  expect((await client.from('occurrence_states').insert(states)).error).toBeNull()

  for (const [change, code] of PAYLOADS) {
    const what = JSON.stringify(change)
    const [mocked] = tables.items
    rev = (await read())?.rev ?? 0
    if (mocked) mocked.rev = rev
    const names: Record<string, string> = { task: categoryId, event: eventCategoryId }
    const given = change as { category_id?: string }
    const category = given.category_id === undefined ? {} : {
      category_id: names[given.category_id] ?? given.category_id,
    }
    expect(await save({ id, expected_rev: rev, ...change, ...category }), what).toEqual([code, code])
    const newRev = await compare(what)
    // The database can raise it more than once.
    expect((tables.items[0]?.rev ?? 0) > rev, what).toBe(newRev > rev)
  }
  expect(await save({ id, expected_rev: rev - 1, title: 'Old' })).toEqual(['PT409', 'PT409'])
  expect(await save({ id: crypto.randomUUID(), expected_rev: 1 })).toEqual(['PT404', 'PT404'])
})

test('alerts and rules that do not fit are refused for an occurrence too', async () => {
  const id = crypto.randomUUID()
  const row = { ...createItemRow(id), kind: 'task' as const, category_id: categoryId, title: 'x' }
  const day = toDay('2026-12-28', 'FREQ=DAILY')
  const payload = { id, category_id: categoryId, title: 'x', ...day }
  expect((await client.rpc('save_item', { payload })).error).toBeNull()
  const edit = async (change: object, reminders: object[]) => {
    const fields = { category_id: categoryId, title: 'x', ...day, ...change }
    const { error } = await client.rpc('edit_occurrence', {
      p_item_id: id,
      p_key: '2026-12-28',
      p_scope: 'all_future',
      p_expected_rev: 1,
      payload: { ...fields, reminders } as unknown as Json,
    })
    return [checkItem({ ...row, ...fields }, reminders), error?.code ?? null]
  }
  expect(await edit({ rrule: 'FREQ=WEEKLY;BYDAY=TU' }, [])).toEqual(['23514', '23514'])
  expect(await edit({}, [FIXED])).toEqual(['23514', '23514'])
  expect(await edit({}, [RELATIVE])).toEqual(['23514', '23514'])
  expect(await edit({}, [ALL_DAY])).toEqual([null, null])
})
