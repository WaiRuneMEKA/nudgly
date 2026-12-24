// The data layer of the app against the real API of the local stack.
import { execFileSync } from 'node:child_process'
import { MutationObserver, QueryClient, type MutationObserverOptions } from '@tanstack/react-query'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, expect, test } from 'vitest'
import {
  createAllDayAlert,
  createFixedAlert,
  createRelativeAlert,
  getDefaultAlerts,
} from '../../shared/alertChoices'
import { addDays } from '../../shared/localTime'
import { getOccurrences } from '../../shared/recurrence'
import { setAllDay } from '../../shared/schedule'
import {
  categoriesQuery,
  setCategoriesVisibleMutation,
  updateCategoryMutation,
} from '../../src/data/categories'
import { ConflictError } from '../../src/data/errors'
import {
  deleteOccurrenceMutation,
  editOccurrenceMutation,
  itemsQuery,
  saveFormMutation,
  saveItemMutation,
  setItemDeletedMutation,
  setCompletedMutation,
  type ItemWithDetails,
} from '../../src/data/items'
import { queryKeys } from '../../src/data/keys'
import { bootstrapMutation, settingsQuery, updateSettingsMutation } from '../../src/data/settings'
import {
  createDraft,
  createDraftSchema,
  readDraft,
  toFields,
  type ItemDraft,
} from '../../src/features/items/draft'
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

test('a series from creating it to editing one occurrence', async () => {
  const [created] = await run(saveItemMutation(client), {
    category_id: await getHomeworkId(),
    title: 'การบ้าน',
    start_at: '2026-12-28T02:00:00Z',
    timezone: 'Asia/Bangkok',
    rrule: 'FREQ=DAILY',
    reminders: [
      { type: 'relative', minutes_before: 10, days_before: null, at_time: null, remind_at: null },
    ],
  })
  if (!created) throw new Error('Nothing returned')
  await run(setCompletedMutation(client), { itemId: created.id, key: '2026-12-29', completed: true })

  const series = await getItem(created.id)
  expect(series).toMatchObject({ kind: 'task', title: 'การบ้าน', reminders: [{ minutes_before: 10 }] })
  const [single] = await run(editOccurrenceMutation(client), {
    itemId: series.id,
    key: '2026-12-29',
    scope: 'this_only',
    expectedRev: series.rev,
    expectedUpdatedAt: series.updated_at,
    fields: {
      all_day: true,
      start_at: null,
      end_at: null,
      start_date: '2026-12-31',
      end_date: '2026-12-31',
      reminders: [],
    },
  })
  const days = { from: '2026-12-28', to: '2026-12-31', timezone: 'Asia/Bangkok' }
  const moved = await getItem(single?.id ?? '')
  expect(getOccurrences(moved, moved.states, days)).toMatchObject([
    { key: 'single', time: { startDate: '2026-12-31' }, completedAt: expect.any(String) as string },
  ])
  const rest = await getItem(series.id)
  expect(getOccurrences(rest, rest.states, days).map(({ key }) => key)).toEqual([
    '2026-12-28',
    '2026-12-30',
    '2026-12-31',
  ])
  const [ended] = await run(deleteOccurrenceMutation(client), {
    itemId: rest.id,
    key: '2026-12-30',
    scope: 'all_future',
    expectedRev: rest.rev,
  })
  expect(ended?.rrule).toBe('FREQ=DAILY;UNTIL=20261229')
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

function toFormFields(item: ItemWithDetails, change: Partial<ItemDraft>) {
  const context = { now: new Date(), timezone: 'Asia/Bangkok', allDayAlertTime: '09:00' }
  const draft = readDraft(item, context)
  return toFields({ ...draft, ...change }, 'Asia/Bangkok', { schedule: draft.schedule, item })
}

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
