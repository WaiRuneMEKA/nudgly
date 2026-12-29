// The data layer of the app against the real API of the local stack.
import { execFileSync } from 'node:child_process'
import { MutationObserver, QueryClient, type MutationObserverOptions } from '@tanstack/react-query'
import { createClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import {
  createAllDayAlert,
  createFixedAlert,
  createRelativeAlert,
  getDefaultAlerts,
} from '../../shared/alertChoices'
import { addDays } from '../../shared/localTime'
import { getOccurrences, getOccurrencesByDate } from '../../shared/recurrence'
import { moveRepeatRule } from '../../shared/repeatChoices'
import { setAllDay } from '../../shared/schedule'
import {
  categoriesQuery,
  setCategoriesVisibleMutation,
  updateCategoryMutation,
} from '../../src/data/categories'
import { ConflictError, NotFoundError } from '../../src/data/errors'
import {
  itemsQuery,
  saveFormMutation,
  saveItemMutation,
  setItemDeletedMutation,
  setCompletedMutation,
  type ItemWithDetails,
} from '../../src/data/items'
import { queryKeys } from '../../src/data/keys'
import {
  deleteOccurrenceMutation,
  editOccurrenceMutation,
  locateOccurrence,
  restoreOccurrenceMutation,
  type OccurrenceSave,
} from '../../src/data/occurrences'
import { followReplacements, isUnknown } from '../../src/data/replacedOccurrences'
import { bootstrapMutation, settingsQuery, updateSettingsMutation } from '../../src/data/settings'
import {
  createDraft,
  createDraftSchema,
  readDraft,
  toFields,
  type ItemDraft,
} from '../../src/features/items/draft'
import { getEditedItem } from '../../src/features/items/occurrence'
import { createAppClient } from '../../src/lib/supabase'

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
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } })
let userId = ''

const run = <Data, Variables, Result>(
  options: MutationObserverOptions<Data, Error, Variables, Result>,
  variables: Variables,
) => new MutationObserver(queryClient, options).mutate(variables)

beforeAll(async () => {
  const credentials = { email: `${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() }
  const { data, error } = await admin.auth.admin.createUser({ ...credentials, email_confirm: true })
  if (error) throw error
  userId = data.user.id
  const login = await client.auth.signInWithPassword(credentials)
  if (login.error) throw login.error
  await run(bootstrapMutation(client), undefined)
})

afterAll(async () => {
  if (!userId) return
  const { error } = await admin.auth.admin.deleteUser(userId)
  if (error) throw error
})

async function getHomeworkId() {
  const categories = await queryClient.query(categoriesQuery(client))
  const homework = categories.find(({ name }) => name === 'Homework')
  if (!homework) throw new Error('No Homework category')
  return homework.id
}

async function getItem(id: string) {
  const item = (await queryClient.query(itemsQuery(client))).find((row) => row.id === id)
  if (!item) throw new Error('No such item')
  return item
}

test('settings and categories', async () => {
  await run(updateSettingsMutation(client), { timezone: 'Europe/Paris', all_day_alert_time: '08:30' })
  await expect(queryClient.query(settingsQuery(client))).resolves.toMatchObject({
    timezone: 'Europe/Paris',
    all_day_alert_time: '08:30:00',
  })
  const id = await getHomeworkId()
  await run(updateCategoryMutation(client), { id, is_visible: false })
  const categories = await queryClient.query(categoriesQuery(client))
  expect(categories.map(({ name, is_visible }) => [name, is_visible])).toEqual([
    ['Homework', false],
    ['Project', true],
    ['Meeting', true],
    ['Exam', true],
    ['Event', true],
  ])
})

test('everything that the form can build', async () => {
  const categories = await queryClient.query(categoriesQuery(client))
  const timezone = 'Asia/Bangkok'
  const context = { now: new Date('2026-12-23T05:20:00Z'), timezone, allDayAlertTime: '08:30' }
  const create = async (kind: string, change: (draft: ItemDraft) => Partial<ItemDraft>) => {
    const draft = createDraft(
      categories.find((category) => category.kind === kind),
      '2026-12-23',
      context,
    )
    const id = crypto.randomUUID()
    const changed = { ...draft, title: ' งาน ', ...change(draft) }
    expect(createDraftSchema(timezone).safeParse(changed).success).toBe(true)
    const fields = toFields(changed, timezone)
    await run(saveFormMutation(client), { item: { id }, fields, tried: [] })
    // The answer was lost, and the user tries again.
    const other = { ...fields, notes: `${fields.notes.slice(0, 9)}!` }
    await run(saveFormMutation(client), { item: { id }, fields: other, tried: [fields] })
    await run(saveFormMutation(client), { item: await getItem(id), fields, tried: [] })
    return getItem(id)
  }

  const event = await create('event', () => ({
    location: 'Hall 4',
    course: 'Geography',
    priority: 3,
    url: 'example.com/a?b=ค',
    notes: 'n'.repeat(10_000),
    alerts: [createRelativeAlert(0), createFixedAlert('2026-12-20', '07:15', timezone)],
  }))
  expect(event).toMatchObject({ kind: 'event', title: 'งาน', location: 'Hall 4', timezone })
  expect(new Date(event.start_at ?? '')).toEqual(new Date('2026-12-23T06:00:00Z'))
  expect(event.reminders.map(({ type }) => type).sort()).toEqual(['absolute', 'relative'])

  const allDay = await create('event', ({ schedule }) => ({
    schedule: { ...setAllDay(schedule, true), endDate: '2026-12-25' },
    alerts: getDefaultAlerts([60, 1440], 'all-day', context.allDayAlertTime),
  }))
  expect(allDay).toMatchObject({ start_date: '2026-12-23', end_date: '2026-12-25', start_at: null })
  expect(allDay.reminders.map(({ days_before }) => days_before).sort()).toEqual([0, 1])

  const timedTask = await create('task', () => ({}))
  expect(timedTask).toMatchObject({ kind: 'task', all_day: false, end_at: null })
  expect(timedTask.start_at).not.toBeNull()
  const dueTask = await create('task', ({ schedule }) => ({
    schedule: { ...schedule, allDay: true },
    alerts: [createAllDayAlert(7, '08:30')],
  }))
  expect(dueTask).toMatchObject({ all_day: true, start_date: '2026-12-23' })
  const undatedTask = await create('task', ({ schedule }) => ({
    schedule: { ...schedule, hasDate: false },
    alerts: [createFixedAlert('2026-12-24', '08:00', timezone)],
  }))
  expect(undatedTask).toMatchObject({ all_day: false, start_at: null, start_date: null })
  expect(undatedTask.reminders).toHaveLength(1)

  // From an event with a time to an all-day task in one step
  const task = categories.find(({ kind }) => kind === 'task')
  const original = readDraft(event, context)
  const schedule = { ...original.schedule, kind: 'task' as const, allDay: true }
  await run(
    saveFormMutation(client),
    {
      item: event,
      fields: toFields(
        { ...original, categoryId: task?.id ?? '', schedule, alerts: [] },
        timezone,
        { schedule: original.schedule, item: event },
      ),
      tried: [],
    },
  )
  await expect(getItem(event.id)).resolves.toMatchObject({
    kind: 'task',
    all_day: true,
    start_at: null,
    end_at: null,
    start_date: '2026-12-23',
    reminders: [],
  })
})

test('showing and hiding several calendars', async () => {
  const ids = (await queryClient.query(categoriesQuery(client))).map(({ id }) => id)
  for (const isVisible of [false, true]) {
    await run(setCategoriesVisibleMutation(client), { ids, isVisible })
    const categories = await queryClient.query(categoriesQuery(client))
    expect(new Set(categories.map(({ is_visible }) => is_visible))).toEqual(new Set([isVisible]))
  }
})

function toFormFields(item: ItemWithDetails, change: Partial<ItemDraft>, key: string | null = null) {
  const context = { now: new Date(), timezone: 'Asia/Bangkok', allDayAlertTime: '09:00' }
  const edited = getEditedItem(item, key)
  const draft = readDraft(edited, context)
  const original = { schedule: draft.schedule, item: edited }
  return toFields({ ...draft, ...change }, 'Asia/Bangkok', original)
}

describe('occurrences', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** The server does the next requests with this name, but nobody hears about it. */
  function loseAnswers(name: string, count = 1) {
    const { fetch } = globalThis
    let left = count
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      const response = await fetch(request)
      if (left === 0 || !request.url.endsWith(`/rpc/${name}`)) return response
      left--
      throw new TypeError('Load failed')
    })
  }

  /** The same, and nothing can be read either. */
  function loseConnection(name: string) {
    const { fetch } = globalThis
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (request.url.endsWith(`/rpc/${name}`)) await fetch(request)
      throw new TypeError('Load failed')
    })
  }

  const complete = (itemId: string, key: string, completedAt?: string) =>
    run(setCompletedMutation(client), {
      itemId,
      key,
      completed: true,
      ...(completedAt !== undefined && { completedAt }),
    })

  const TIME = '2026-12-01T08:00:00+00:00'

  /** Every day from Monday, 28 December at 09:00, with the 30th and the 31st completed. */
  async function createSeries(rrule = 'FREQ=DAILY') {
    const [created] = await run(saveItemMutation(client), {
      category_id: await getHomeworkId(),
      title: 'การบ้าน',
      start_at: '2026-12-28T02:00:00Z',
      timezone: 'Asia/Bangkok',
      rrule: 'FREQ=DAILY',
      reminders: [createRelativeAlert(10)],
    })
    if (!created) throw new Error('Nothing returned')
    await complete(created.id, '2026-12-30', TIME)
    await complete(created.id, '2026-12-31', TIME)
    const { id, rev, updated_at } = await getItem(created.id)
    await run(saveItemMutation(client), {
      id,
      expected_rev: rev,
      expected_updated_at: updated_at,
      rrule,
    })
    return getItem(id)
  }

  const describeItem = ({ id }: { id: string }) =>
    getItem(id).then((item) => {
      const days = { from: '2026-12-28', to: '2027-01-02', timezone: 'Asia/Bangkok' }
      return getOccurrences(item, item.states, days).map(({ key, completedAt }) => {
        const time = completedAt === null ? '' : completedAt === TIME ? ' done' : ' done later'
        return key + time
      })
    })

  const createSave = (
    item: ItemWithDetails,
    key: string,
    scope: OccurrenceSave['scope'],
    change: Partial<ItemDraft>,
  ): OccurrenceSave => ({
    item,
    key,
    scope,
    newId: crypto.randomUUID(),
    fields: toFormFields(item, change, key),
    tried: [],
  })
  const save = (occurrence: OccurrenceSave) => run(editOccurrenceMutation(client), occurrence)
  const countItems = async () => (await queryClient.query(itemsQuery(client))).length

  test('this one only, which keeps its completion', async () => {
    const series = await createSeries()
    const form = createSave(series, '2026-12-30', 'this_only', { title: 'Alone' })
    const saved = await save(form)
    expect(saved).toMatchObject({ id: form.newId, key: 'single' })
    // Both are in the cache at once, as the server has them.
    const cached = queryClient.getQueryData<ItemWithDetails[]>(queryKeys.items) ?? []
    for (const item of saved.items) {
      expect(cached.find(({ id }) => id === item.id)).toEqual(await getItem(item.id))
    }
    expect(followReplacements({ id: series.id, key: '2026-12-30' })).toEqual({
      id: form.newId,
      key: 'single',
    })
    await expect(getItem(form.newId)).resolves.toMatchObject({
      title: 'Alone',
      rrule: null,
      start_at: '2026-12-30T02:00:00+00:00',
      reminders: [{ minutes_before: 10 }],
    })
    await expect(describeItem({ id: form.newId })).resolves.toEqual(['single done'])
    await expect(describeItem(series)).resolves.toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-31 done',
      '2027-01-01',
      '2027-01-02',
    ])
  })

  test('all future ones, which move a day with their completions', async () => {
    const series = await createSeries()
    const { schedule } = readDraft(getEditedItem(series, '2026-12-30'), {
      now: new Date(),
      timezone: 'Asia/Bangkok',
      allDayAlertTime: '09:00',
    })
    const moved = { ...schedule, startDate: '2026-12-31', endDate: '2026-12-31' }
    const form = createSave(series, '2026-12-30', 'all_future', { schedule: moved })
    await expect(save(form)).resolves.toMatchObject({ id: form.newId, key: '2026-12-31' })
    await expect(describeItem({ id: form.newId })).resolves.toEqual([
      '2026-12-31 done',
      '2027-01-01 done',
      '2027-01-02',
    ])
    await expect(describeItem(series)).resolves.toEqual(['2026-12-28', '2026-12-29'])
    // At the first occurrence, the item itself changes.
    const rest = await getItem(series.id)
    const first = createSave(rest, '2026-12-28', 'all_future', { title: 'Short' })
    await expect(save(first)).resolves.toMatchObject({ id: series.id, key: '2026-12-28' })
    await expect(getItem(series.id)).resolves.toMatchObject({ title: 'Short' })
  })

  test('a completion since the form was opened is not a conflict, a change is', async () => {
    const series = await createSeries()
    await complete(series.id, '2027-01-01', TIME)
    queryClient.clear()
    const form = createSave(series, '2026-12-31', 'all_future', { title: 'New' })
    await save(form)
    await expect(describeItem({ id: form.newId })).resolves.toEqual([
      '2026-12-31 done',
      '2027-01-01 done',
      '2027-01-02',
    ])

    const other = await createSeries()
    await run(saveItemMutation(client), {
      id: other.id,
      expected_rev: other.rev,
      expected_updated_at: other.updated_at,
      notes: 'Theirs',
    })
    const late = createSave(other, '2026-12-30', 'this_only', { title: 'Mine' })
    await expect(save(late)).rejects.toBeInstanceOf(ConflictError)
    await expect(getItem(other.id)).resolves.toMatchObject({ notes: 'Theirs', title: 'การบ้าน' })

    // Another device has deleted the occurrence.
    await run(deleteOccurrenceMutation(client), {
      item: await getItem(other.id),
      key: '2026-12-30',
      scope: 'this_only',
    })
    const gone = createSave(await getItem(other.id), '2026-12-30', 'this_only', {})
    await expect(save(gone)).rejects.toBeInstanceOf(NotFoundError)
  })

  test.each([
    ['this_only', '2026-12-30'],
    ['all_future', '2026-12-30'],
    // Changes the item itself.
    ['all_future', '2026-12-28'],
  ] as const)('a lost answer: %s from %s', async (scope, key) => {
    const series = await createSeries()
    const form = createSave(series, key, scope, { title: 'First' })
    loseAnswers('edit_occurrence')
    await expect(save(form)).rejects.toMatchObject({ code: '' })
    const count = await countItems()

    // The same again, also when the cache has the new version by now.
    const again = { ...form, tried: [form] }
    const saved = await save(again)
    const expected = await describeItem(saved)
    expect(await countItems()).toBe(count)
    queryClient.clear()
    await expect(save(again)).resolves.toMatchObject({ id: saved.id, key: saved.key })

    // Something else was typed since.
    const fields = { ...form.fields, title: 'Second', notes: 'More' }
    const last = await save({ ...again, fields })
    expect(last).toMatchObject({ id: saved.id, key: saved.key })
    await expect(getItem(saved.id)).resolves.toMatchObject({ title: 'Second', notes: 'More' })
    expect(await countItems()).toBe(count)
    await expect(describeItem(saved)).resolves.toEqual(expected)
    expect(expected).toContain(scope === 'this_only' ? 'single done' : '2026-12-31 done')
  })

  test('after a lost answer, another scope or a change by someone else is a conflict', async () => {
    const series = await createSeries()
    const form = createSave(series, '2026-12-30', 'this_only', { title: 'Mine' })
    loseAnswers('edit_occurrence')
    await expect(save(form)).rejects.toMatchObject({ code: '' })
    const other = { ...form, scope: 'all_future', tried: [form] } as const
    await expect(save(other)).rejects.toBeInstanceOf(ConflictError)
    // Loading the new version finds it.
    expect(followReplacements({ id: series.id, key: '2026-12-30' }).id).toBe(form.newId)

    const created = await getItem(form.newId)
    await run(saveItemMutation(client), {
      id: created.id,
      expected_rev: created.rev,
      expected_updated_at: created.updated_at,
      title: 'Theirs',
    })
    await expect(save({ ...form, tried: [form] })).rejects.toBeInstanceOf(ConflictError)
    await expect(getItem(form.newId)).resolves.toMatchObject({ title: 'Theirs' })
    await run(setItemDeletedMutation(client), { item: await getItem(form.newId), deleted: true })
    await expect(save({ ...form, tried: [form] })).rejects.toBeInstanceOf(NotFoundError)
  })

  test('the last occurrence alone leaves no empty series behind', async () => {
    const series = await createSeries('FREQ=DAILY;UNTIL=20261228')
    const form = createSave(series, '2026-12-28', 'this_only', { title: 'Alone' })
    loseAnswers('edit_occurrence')
    await expect(save(form)).rejects.toMatchObject({ code: '' })
    await expect(save({ ...form, tried: [form] })).resolves.toMatchObject({ id: form.newId })
    await expect(getItem(series.id)).rejects.toThrow('No such item')
    await expect(getItem(form.newId)).resolves.toMatchObject({ title: 'Alone' })
  })

  test.each([
    ['this_only', '2026-12-30', 'FREQ=DAILY'],
    ['all_future', '2026-12-30', 'FREQ=DAILY'],
    // Nothing is left, so the item moves to the trash.
    ['all_future', '2026-12-28', 'FREQ=DAILY'],
    ['this_only', '2026-12-28', 'FREQ=DAILY;UNTIL=20261228'],
  ] as const)('Undo brings back %s from %s of %s', async (scope, key, rrule) => {
    const item = await createSeries(rrule)
    const before = await describeItem(item)
    loseConnection('delete_occurrence')
    const remove = () => run(deleteOccurrenceMutation(client), { item, key, scope })
    await expect(remove()).rejects.toMatchObject({ code: '' })
    vi.unstubAllGlobals()
    queryClient.clear()
    const deleted = await remove()
    const items = await queryClient.query(itemsQuery(client))
    const rest = items.find(({ id }) => id === item.id)
    if (deleted.rest.deleted_at === null) {
      expect(deleted.rest).toEqual(rest)
      const days = await describeItem(item)
      expect(days.some((day) => day.startsWith(key))).toBe(false)
      // Undo also after another occurrence was completed
      await complete(item.id, '2026-12-28', TIME)
    } else expect(rest).toBeUndefined()

    vi.unstubAllGlobals()
    loseAnswers(
      deleted.rest.deleted_at !== null
        ? 'set_item_deleted'
        : scope === 'this_only'
          ? 'restore_occurrence'
          : 'save_item',
    )
    const undo = () => run(restoreOccurrenceMutation(client), deleted)
    await expect(undo()).rejects.toMatchObject({ code: '' })
    queryClient.clear()
    await undo()
    const [first, ...others] = await describeItem(item)
    expect(first).toBe(deleted.rest.deleted_at === null ? '2026-12-28 done' : before[0])
    expect(others).toEqual(before.slice(1))
  })

  test('Undo of one occurrence only needs its date in the series, still deleted', async () => {
    const remove = async (item: ItemWithDetails, key = '2026-12-30') =>
      run(deleteOccurrenceMutation(client), { item, key, scope: 'this_only' })
    const undo = (deleted: Awaited<ReturnType<typeof remove>>) =>
      run(restoreOccurrenceMutation(client), deleted)
    const edit = async (id: string, change: Partial<ItemDraft>, key = '2026-12-28') =>
      save(createSave(await getItem(id), key, 'all_future', change))

    const series = await createSeries()
    const before = await describeItem(series)
    const deleted = await remove(series)
    await edit(series.id, { title: 'Renamed' })
    await undo(deleted)
    await expect(describeItem(series)).resolves.toEqual(before)
    await expect(getItem(series.id)).resolves.toMatchObject({ title: 'Renamed' })
    // Again, as after an answer that was lost
    queryClient.clear()
    await undo(deleted)
    await expect(describeItem(series)).resolves.toEqual(before)

    // The date went to another series.
    const split = await createSeries()
    const other = await remove(split)
    const { id } = await edit(split.id, { title: 'Later' }, '2026-12-29')
    await expect(undo(other)).rejects.toBeInstanceOf(ConflictError)
    await expect(describeItem({ id })).resolves.not.toContain('2026-12-30 done')

    // The deleted one is at another date now, and that date has one that was never deleted.
    const shifted = await createSeries()
    const moved = await remove(shifted)
    const { schedule } = readDraft(await getItem(shifted.id), {
      now: new Date(),
      timezone: 'Asia/Bangkok',
      allDayAlertTime: '09:00',
    })
    const next = { ...schedule, startDate: '2026-12-29', endDate: '2026-12-29' }
    await edit(shifted.id, { schedule: next })
    const days = await describeItem(shifted)
    expect(days).toContain('2026-12-30')
    await expect(undo(moved)).rejects.toBeInstanceOf(ConflictError)
    await expect(describeItem(shifted)).resolves.toEqual(days)

    // The same when the one that has that date now was deleted too.
    const both = await createSeries()
    await remove(both, '2026-12-29')
    const second = await remove(await getItem(both.id))
    await edit(both.id, { schedule: next })
    const left = await describeItem(both)
    expect(left).not.toContain('2026-12-30')
    await expect(undo(second)).rejects.toBeInstanceOf(ConflictError)
    await expect(describeItem(both)).resolves.toEqual(left)
  })

  test('deleting after a save whose answer was lost, with the old version', async () => {
    const remove = (item: ItemWithDetails, key: string, scope: OccurrenceSave['scope']) =>
      run(deleteOccurrenceMutation(client), { item, key, scope })
    const loseSave = async (scope: OccurrenceSave['scope']) => {
      const series = await createSeries()
      const form = createSave(series, '2026-12-30', scope, { title: 'Mine' })
      loseAnswers('edit_occurrence')
      await expect(save(form)).rejects.toMatchObject({ code: '' })
      vi.unstubAllGlobals()
      return { series, newId: form.newId }
    }

    const alone = await loseSave('this_only')
    // The later ones are in another item than the one that was saved alone.
    await expect(remove(alone.series, '2026-12-30', 'all_future')).rejects.toBeInstanceOf(
      ConflictError,
    )
    await expect(describeItem({ id: alone.newId })).resolves.toEqual(['single done'])
    const days = ['2026-12-28', '2026-12-29', '2026-12-31 done', '2027-01-01', '2027-01-02']
    await expect(describeItem(alone.series)).resolves.toEqual(days)
    const deleted = await remove(alone.series, '2026-12-30', 'this_only')
    await expect(getItem(alone.newId)).rejects.toThrow('No such item')
    await run(restoreOccurrenceMutation(client), deleted)
    await expect(describeItem({ id: alone.newId })).resolves.toEqual(['single done'])
    await expect(describeItem(alone.series)).resolves.toEqual(days)

    const split = await loseSave('all_future')
    // They ended with the change and were not deleted.
    await expect(remove(split.series, '2026-12-31', 'all_future')).rejects.toBeInstanceOf(
      ConflictError,
    )
    await remove(split.series, '2026-12-30', 'all_future')
    await expect(getItem(split.newId)).rejects.toThrow('No such item')
    await expect(describeItem(split.series)).resolves.toEqual(['2026-12-28', '2026-12-29'])
  })

  test('only an own deletion counts as done when the occurrence is gone', async () => {
    const remove = (item: ItemWithDetails, scope: OccurrenceSave['scope']) =>
      run(deleteOccurrenceMutation(client), { item, key: '2026-12-30', scope })
    for (const scope of ['this_only', 'all_future'] as const) {
      // Another device, which this one hears nothing of
      const theirs = {
        change: (item: ItemWithDetails) =>
          client.rpc('edit_occurrence', {
            p_item_id: item.id,
            p_key: '2026-12-30',
            p_scope: scope,
            p_expected_rev: item.rev,
            p_expected_updated_at: item.updated_at,
            p_new_id: crypto.randomUUID(),
            payload: {
              ...createSave(item, '2026-12-30', scope, { title: 'Theirs' }).fields,
              ...(scope === 'this_only' && { rrule: null }),
            },
          }),
        delete: (item: ItemWithDetails) =>
          client.rpc('delete_occurrence', {
            p_item_id: item.id,
            p_key: '2026-12-30',
            p_scope: scope,
            p_expected_rev: item.rev,
          }),
      }
      // The same after a request to delete it that has not arrived: only a deletion creates no item.
      const unsent = await createSeries()
      const { fetch } = globalThis
      vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
        new Request(input, init).url.endsWith('/rpc/delete_occurrence')
          ? Promise.reject(new TypeError('Load failed'))
          : fetch(input, init),
      )
      await expect(remove(unsent, scope)).rejects.toMatchObject({ code: '' })
      vi.unstubAllGlobals()
      expect((await theirs.change(unsent)).error).toBeNull()
      const changed = await describeItem(unsent)
      await expect(remove(unsent, scope)).rejects.toBeInstanceOf(NotFoundError)
      await expect(describeItem(unsent)).resolves.toEqual(changed)

      for (const change of Object.values(theirs)) {
        const series = await createSeries()
        expect((await change(series)).error).toBeNull()
        const left = await describeItem(series)
        queryClient.clear()
        await expect(remove(series, scope)).rejects.toBeInstanceOf(NotFoundError)
        await expect(describeItem(series)).resolves.toEqual(left)
      }

      const series = await createSeries()
      const before = await describeItem(series)
      loseAnswers('delete_occurrence')
      const deleted = await remove(series, scope)
      vi.unstubAllGlobals()
      expect(await describeItem(series)).not.toContain('2026-12-30 done')
      await run(restoreOccurrenceMutation(client), deleted)
      await expect(describeItem(series)).resolves.toEqual(before)
    }
  })

  test('a change of all later ones that raises the rev once is not taken for a deletion', async () => {
    // Without states that move along, only the time says what has happened.
    const [created] = await run(saveItemMutation(client), {
      category_id: await getHomeworkId(),
      title: 'x',
      start_date: '2026-12-28',
      end_date: '2026-12-28',
      all_day: true,
      rrule: 'FREQ=DAILY',
    })
    const series = await getItem(created?.id ?? '')
    const remove = () =>
      run(deleteOccurrenceMutation(client), {
        item: series,
        key: '2026-12-30',
        scope: 'all_future',
      })
    const { fetch } = globalThis
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      new Request(input, init).url.endsWith('/rpc/delete_occurrence')
        ? Promise.reject(new TypeError('Load failed'))
        : fetch(input, init),
    )
    await expect(remove()).rejects.toMatchObject({ code: '' })
    vi.unstubAllGlobals()
    const { error } = await client.rpc('edit_occurrence', {
      p_item_id: series.id,
      p_key: '2026-12-30',
      p_scope: 'all_future',
      p_expected_rev: series.rev,
      p_expected_updated_at: series.updated_at,
      p_new_id: crypto.randomUUID(),
      payload: createSave(series, '2026-12-30', 'all_future', { title: 'Theirs' }).fields,
    })
    expect(error).toBeNull()
    const left = await getItem(series.id)
    expect(left).toMatchObject({ rev: series.rev + 1, rrule: 'FREQ=DAILY;UNTIL=20261229' })
    await expect(remove()).rejects.toBeInstanceOf(NotFoundError)
    await expect(getItem(series.id)).resolves.toEqual(left)
  })

  test('the app does not guess where the later ones are after a change of the weekdays', async () => {
    const [created] = await run(saveItemMutation(client), {
      category_id: await getHomeworkId(),
      title: 'x',
      start_date: '2026-12-28',
      end_date: '2026-12-28',
      all_day: true,
      rrule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR',
    })
    const id = created?.id ?? ''
    await complete(id, '2026-12-30', TIME)
    const form = createSave(await getItem(id), '2026-12-28', 'all_future', {})
    await save({ ...form, fields: { ...form.fields, rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE' } })
    // The second one is on Tuesday now, and the one on Wednesday was on Friday.
    await expect(getItem(id)).resolves.toMatchObject({
      states: [{ occurrence_key: '2026-12-29' }],
    })
    expect(isUnknown(followReplacements({ id, key: '2026-12-30' }))).toBe(true)
  })

  test('every second week keeps its days together across Sunday, with their states', async () => {
    const day = { all_day: true, start_date: '2026-12-28', end_date: '2026-12-28' }
    const rrule = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE'
    const [created] = await run(saveItemMutation(client), {
      category_id: await getHomeworkId(),
      title: 'x',
      ...day,
      rrule,
    })
    const id = created?.id ?? ''
    for (const key of ['2026-12-28', '2026-12-30', '2027-01-13']) await complete(id, key, TIME)
    const list = async (itemId: string) => {
      const item = await getItem(itemId)
      return getOccurrencesByDate(item, item.states, '2026-12-01', '2027-02-07').map(
        ({ key, completedAt }) => key + (completedAt === null ? '' : ' done'),
      )
    }
    /** As a drag by some days does it. */
    const move = async (itemId: string, key: string, days: number) => {
      const item = await getItem(itemId)
      const edited = getEditedItem(item, key)
      const to = { ...edited, start_date: addDays(key, days), end_date: addDays(key, days) }
      const form = createSave(item, key, 'all_future', {})
      const rule = moveRepeatRule(edited, to, 'Asia/Bangkok')
      return save({
        ...form,
        fields: { ...form.fields, start_date: to.start_date, end_date: to.end_date, rrule: rule },
      })
    }
    const before = await list(id)
    // From the second week on. What was before stays as it was.
    const saved = await move(id, '2027-01-11', 4)
    await expect(getItem(saved.id)).resolves.toMatchObject({
      rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH',
    })
    await expect(list(saved.id)).resolves.toEqual([
      '2027-01-15',
      '2027-01-17 done',
      '2027-01-29',
      '2027-01-31',
    ])
    await expect(list(id)).resolves.toEqual(before.slice(0, 2))
    const back = await move(saved.id, '2027-01-15', -4)
    await expect(getItem(back.id)).resolves.toMatchObject({ rrule })
    await expect(list(back.id)).resolves.toEqual(before.slice(2))
  })

  test.each([
    ['this_only', '2026-12-30', 'single'],
    ['all_future', '2026-12-30', '2026-12-31'],
    ['all_future', '2026-12-28', '2026-12-29'],
  ] as const)('where %s from %s is after a lost answer', async (scope, key, newKey) => {
    const series = await createSeries()
    const { schedule } = readDraft(getEditedItem(series, key), {
      now: new Date(),
      timezone: 'Asia/Bangkok',
      allDayAlertTime: '09:00',
    })
    const startDate = addDays(key, 1)
    const change = { schedule: { ...schedule, startDate, endDate: startDate } }
    const form = createSave(series, key, scope, change)
    const tried = [form]
    // Nothing has arrived.
    await expect(locateOccurrence(client, { ...form, tried })).resolves.toMatchObject({
      id: series.id,
      key,
      isOwn: true,
    })
    loseAnswers('edit_occurrence')
    await expect(save(form)).rejects.toMatchObject({ code: '' })
    const located = await locateOccurrence(client, { ...form, tried })
    const id = key === '2026-12-28' ? series.id : form.newId
    expect(located).toMatchObject({ id, key: newKey, isOwn: true, isAlone: scope === 'this_only' })

    const changed = await getItem(id)
    await run(saveItemMutation(client), {
      id,
      expected_rev: changed.rev,
      expected_updated_at: changed.updated_at,
      title: 'Theirs',
    })
    await expect(locateOccurrence(client, { ...form, tried })).resolves.toMatchObject({
      id,
      isOwn: false,
    })
  })

  test('the time of a completion that comes back', async () => {
    const series = await createSeries()
    await run(setCompletedMutation(client), {
      itemId: series.id,
      key: '2026-12-30',
      completed: false,
    })
    await complete(series.id, '2026-12-30', TIME)
    await complete(series.id, '2026-12-29')
    await expect(describeItem(series)).resolves.toEqual([
      '2026-12-28',
      '2026-12-29 done later',
      '2026-12-30 done',
      '2026-12-31 done',
      '2027-01-01',
      '2027-01-02',
    ])
  })
})

test('completing a task does not get in the way of saving or deleting it', async () => {
  const [created] = await run(saveItemMutation(client), {
    category_id: await getHomeworkId(),
    title: 'Essay',
  })
  if (!created) throw new Error('Nothing returned')
  const opened = await getItem(created.id)
  // The cache is empty, so the form only knows the old rev.
  await run(setCompletedMutation(client), { itemId: opened.id, key: 'single', completed: true })
  queryClient.clear()
  const saved = await run(saveFormMutation(client), {
    item: opened,
    fields: toFormFields(opened, { notes: 'Two pages' }),
    tried: [],
  })
  expect(saved).toMatchObject({ notes: 'Two pages' })
  expect((await getItem(opened.id)).states).toMatchObject([{ occurrence_key: 'single' }])

  const other = await getItem(opened.id)
  await run(saveItemMutation(client), {
    id: other.id,
    expected_rev: other.rev,
    expected_updated_at: other.updated_at,
    notes: 'Three pages',
  })
  queryClient.clear()
  const late = run(saveFormMutation(client), {
    item: other,
    fields: toFormFields(other, { title: 'x' }),
    tried: [],
  })
  await expect(late).rejects.toBeInstanceOf(ConflictError)

  const current = await getItem(opened.id)
  await run(setCompletedMutation(client), { itemId: opened.id, key: 'single', completed: false })
  queryClient.clear()
  const deleted = await run(setItemDeletedMutation(client), { item: current, deleted: true })
  expect(deleted.deleted_at).not.toBeNull()
  await run(setItemDeletedMutation(client), { item: deleted, deleted: false })
  // The answer was lost, and another device has changed the item since.
  const restored = await getItem(opened.id)
  await run(saveItemMutation(client), {
    id: restored.id,
    expected_rev: restored.rev,
    expected_updated_at: restored.updated_at,
    title: 'Long essay',
  })
  queryClient.clear()
  await expect(
    run(setItemDeletedMutation(client), { item: deleted, deleted: false }),
  ).resolves.toMatchObject({ title: 'Long essay', deleted_at: null })
  await expect(getItem(opened.id)).resolves.toMatchObject({ notes: 'Three pages' })
})

test('completing a task does not hide that another device changed its alerts', async () => {
  const [created] = await run(saveItemMutation(client), {
    category_id: await getHomeworkId(),
    title: 'Essay',
    start_at: '2026-12-28T02:00:00Z',
    reminders: [createRelativeAlert(10)],
  })
  if (!created) throw new Error('Nothing returned')
  const seen = await getItem(created.id)
  const cached = queryClient.getQueryData<ItemWithDetails[]>(queryKeys.items)

  // Device B, while device A still shows the old alert
  await run(saveItemMutation(client), {
    id: seen.id,
    expected_rev: seen.rev,
    expected_updated_at: seen.updated_at,
    reminders: [createRelativeAlert(1440)],
  })
  await queryClient.cancelQueries()
  queryClient.setQueryData(queryKeys.items, cached)

  await run(setCompletedMutation(client), { itemId: seen.id, key: 'single', completed: true })
  await queryClient.cancelQueries()
  const opened = queryClient
    .getQueryData<ItemWithDetails[]>(queryKeys.items)
    ?.find(({ id }) => id === seen.id)
  if (!opened) throw new Error('Not in the cache')
  expect(opened.states).toMatchObject([{ occurrence_key: 'single' }])
  const saving = run(saveFormMutation(client), {
    item: opened,
    fields: toFormFields(opened, { notes: 'Two pages' }),
    tried: [],
  })
  await expect(saving).rejects.toBeInstanceOf(ConflictError)
  expect((await getItem(seen.id)).reminders).toMatchObject([{ minutes_before: 1440 }])
})

test('saving an item that another device has deleted says so', async () => {
  const [created] = await run(saveItemMutation(client), {
    category_id: await getHomeworkId(),
    title: 'Before',
  })
  const item = await getItem(created?.id ?? '')
  const { error } = await client.rpc('set_item_deleted', {
    p_item_id: item.id,
    p_deleted: true,
    p_expected_rev: item.rev,
  })
  expect(error).toBeNull()
  const fields = toFormFields(item, { title: 'After' })
  await expect(
    run(saveFormMutation(client), { item, fields, tried: [] }),
  ).rejects.toBeInstanceOf(NotFoundError)
})

test('of two devices that save at the same time, one gets a conflict', async () => {
  const [created] = await run(saveItemMutation(client), {
    category_id: await getHomeworkId(),
    title: 'Original',
  })
  if (!created) throw new Error('Nothing returned')
  const version = {
    id: created.id,
    expected_rev: created.rev,
    expected_updated_at: created.updated_at,
  }
  // Notes do not raise rev, so this also shows that updated_at catches them.
  const results = await Promise.allSettled([
    run(saveItemMutation(client), { ...version, notes: 'Mac' }),
    run(saveItemMutation(client), { ...version, notes: 'iPhone' }),
  ])
  const failures = results.filter((result) => result.status === 'rejected')
  expect(failures).toHaveLength(1)
  expect(failures[0]?.reason).toBeInstanceOf(ConflictError)
})

test('reads more rows than the API returns at once', async () => {
  const categoryId = await getHomeworkId()
  const before = (await queryClient.query(itemsQuery(client))).length
  const { error } = await client
    .from('items')
    .insert(
      Array.from({ length: 1001 }, () => ({ category_id: categoryId, kind: 'task', title: 'x' })),
    )
  expect(error).toBeNull()
  // The limit is real: an ordinary request gets only a part.
  expect((await client.from('items').select('id')).data).toHaveLength(1000)
  await expect(queryClient.query(itemsQuery(client))).resolves.toHaveLength(before + 1001)
})

test('reads more states of one item than the API returns at once', async () => {
  const [series] = await run(saveItemMutation(client), {
    category_id: await getHomeworkId(),
    title: 'Every day',
    all_day: true,
    start_date: '2020-01-01',
    end_date: '2020-01-01',
    rrule: 'FREQ=DAILY',
  })
  if (!series) throw new Error('Nothing returned')
  const { error } = await client.from('occurrence_states').insert(
    Array.from({ length: 2100 }, (_, day) => ({
      item_id: series.id,
      occurrence_key: addDays('2020-01-01', day),
      completed_at: '2026-01-01T00:00:00Z',
    })),
  )
  expect(error).toBeNull()
  const { states } = await getItem(series.id)
  expect(new Set(states.map((state) => state.occurrence_key)).size).toBe(2100)
})
