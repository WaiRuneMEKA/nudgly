// The data layer of the app against the real API of the local stack.
import { execFileSync } from 'node:child_process'
import { MutationObserver, QueryClient, type MutationObserverOptions } from '@tanstack/react-query'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { addDays } from '../../shared/localTime'
import { getOccurrences } from '../../shared/recurrence'
import { categoriesQuery, updateCategoryMutation } from '../../src/data/categories'
import { ConflictError } from '../../src/data/errors'
import {
  deleteOccurrenceMutation,
  editOccurrenceMutation,
  itemsQuery,
  saveItemMutation,
  setCompletedMutation,
} from '../../src/data/items'
import { bootstrapMutation, settingsQuery, updateSettingsMutation } from '../../src/data/settings'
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

const run = <Data, Variables>(
  options: MutationObserverOptions<Data, Error, Variables>,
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
