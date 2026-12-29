// The notification dispatcher against the real database, with a push service that only takes notes. Its rules
// are tested one by one in supabase/tests/dispatch.test.sql. This is about whole stories.
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getAlertTag } from '../../shared/alertTag'
import { addDays, getLocalDate, getWeekday } from '../../shared/localTime'
import type { Database, Json } from '../../src/lib/database.types'
import { createAppClient } from '../../src/lib/supabase'
import { dispatch, type DispatchClient } from '../../supabase/functions/_shared/dispatcher'
import type { PushMessage, PushStatus } from '../../supabase/functions/_shared/pushTypes'

const status = JSON.parse(
  execFileSync('npx', ['supabase', 'status', '--output', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
) as Record<'API_URL' | 'PUBLISHABLE_KEY' | 'SECRET_KEY', string>
if (new URL(status.API_URL).hostname !== '127.0.0.1') throw new Error('Not the local stack')

const TIMEZONE = 'Asia/Bangkok'
const MINUTE = 60_000
const HOUR = 60 * MINUTE

const admin = createClient<Database>(status.API_URL, status.SECRET_KEY, {
  auth: { persistSession: false },
})
const server: DispatchClient = {
  rpc: (name, args) => admin.rpc(name as 'claim_jobs', args as { p_limit: number }),
}

/** Returns the data, or fails with the error of the database. */
async function read<Data>(
  request: PromiseLike<{ data: Data; error: { message: string } | null }>,
): Promise<NonNullable<Data>> {
  const { data, error } = await request
  if (error) throw new Error(error.message)
  if (data === null || data === undefined) throw new Error('No data')
  return data
}

const userIds: string[] = []

async function createUser() {
  const credentials = { email: `${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() }
  const { data, error } = await admin.auth.admin.createUser({ ...credentials, email_confirm: true })
  if (error) throw error
  userIds.push(data.user.id)
  const client = createAppClient({
    supabaseUrl: status.API_URL,
    supabaseKey: status.PUBLISHABLE_KEY,
    vapidPublicKey: '',
  })
  const login = await client.auth.signInWithPassword(credentials)
  if (login.error) throw login.error
  await client.rpc('bootstrap_user')
  const categories = await read(client.from('categories').select('id, name'))
  const categoryId = categories.find(({ name }) => name === 'Homework')?.id ?? ''

  const getRow = async (id: string) => read(client.from('items').select().eq('id', id).single())
  const save = async (payload: Record<string, Json>) => {
    const [row] = await read(client.rpc('save_item', { payload }))
    if (!row) throw new Error('Nothing was saved')
    return row
  }
  return {
    client,
    getRow,
    /** A task that is due in an hour, with an alert at that time, unless the fields say more. */
    create: async (fields: Record<string, Json> = {}) =>
      save({ category_id: categoryId, title: 'Report', ...inOneHour(), ...fields }),
    edit: async (id: string, fields: Record<string, Json>) =>
      save({ id, expected_rev: (await getRow(id)).rev, ...fields }),
    complete: async (id: string, key: string, isCompleted = true) =>
      read(
        client.rpc('set_occurrence_completed', {
          p_item_id: id,
          p_key: key,
          p_completed: isCompleted,
        }),
      ),
    addDevice: async (name: string) =>
      (
        await read(
          client
            .from('push_subscriptions')
            .insert({
              endpoint: `https://push.example/${crypto.randomUUID()}`,
              p256dh: 'p'.repeat(87),
              auth: 'a'.repeat(22),
              device_name: name,
            })
            .select('id')
            .single(),
        )
      ).id,
  }
}

const AT_START = [{ type: 'relative', minutes_before: 0 }]
const startAt = (ms: number) => new Date(Math.floor(ms / MINUTE) * MINUTE).toISOString()
const inOneHour = () => ({ start_at: startAt(Date.now() + HOUR), reminders: AT_START })

const getJobs = (itemId: string) =>
  read(admin.from('notification_jobs').select().eq('item_id', itemId).order('fire_at'))
const getStatuses = async (itemId: string) => (await getJobs(itemId)).map((job) => job.status)

/** The next attempt of these jobs is due. The alert itself stays the same, so building keeps the job. */
async function makeDue(itemId: string, key?: string) {
  const change = admin
    .from('notification_jobs')
    .update({ next_attempt_at: new Date(Date.now() - MINUTE).toISOString() })
    .eq('item_id', itemId)
    .eq('status', 'pending')
  await read((key === undefined ? change : change.eq('occurrence_key', key)).select('id'))
}

interface Sent extends PushMessage {
  device: string
}

function createPushService(answer: (device: string) => PushStatus | Promise<PushStatus> = () => 201) {
  const sent: Sent[] = []
  return {
    sent,
    /** What reached these devices */
    to: (...devices: string[]) => sent.filter(({ device }) => devices.includes(device)),
    run: (client = server) =>
      dispatch({
        client,
        send: (subscriptions, message) =>
          Promise.all(
            subscriptions.map(async ({ id }) => {
              sent.push({ ...message, device: id })
              return { id, status: await answer(id) }
            }),
          ),
      }),
  }
}

let user: Awaited<ReturnType<typeof createUser>>
let phone = ''

beforeAll(async () => {
  user = await createUser()
  phone = await user.addDevice('Phone')
})

afterAll(async () => {
  for (const id of userIds) {
    const { error } = await admin.auth.admin.deleteUser(id)
    if (error) throw error
  }
})

test('an alert is sent once, with the title as it is then', async () => {
  const push = createPushService()
  const item = await user.create({ title: 'Report' })
  await push.run()
  expect(push.to(phone)).toEqual([])
  expect(await getStatuses(item.id)).toEqual(['pending'])

  await makeDue(item.id)
  await user.edit(item.id, { title: 'รายงาน' })
  await push.run()
  await push.run()
  const fireAt = new Date(item.start_at ?? '')
  expect(push.to(phone)).toEqual([
    {
      device: phone,
      title: 'รายงาน',
      body: expect.stringMatching(/^Homework · Due (today|tomorrow) at \d\d:\d\d$/) as string,
      url: `/items/${item.id}`,
      tag: getAlertTag(item.id, 'single', fireAt),
    },
  ])
  expect(await getJobs(item.id)).toMatchObject([
    { status: 'sent', attempts: 1, last_error: null, occurs_at: item.start_at },
  ])
  const device = await read(
    admin.from('push_subscriptions').select('last_success_at').eq('id', phone).single(),
  )
  expect(device.last_success_at).not.toBeNull()
})

test('an item that moves has its alert at the new time only', async () => {
  const push = createPushService()
  const item = await user.create()
  await push.run()
  await makeDue(item.id)
  const later = startAt(Date.now() + 3 * HOUR)
  await user.edit(item.id, { start_at: later })
  await push.run()
  expect(push.to(phone)).toEqual([])
  const jobs = await getJobs(item.id)
  expect(jobs.map((job) => [job.status, new Date(job.fire_at).toISOString()])).toEqual([
    ['pending', later],
  ])
  await makeDue(item.id)
  await push.run()
  expect(push.to(phone)).toHaveLength(1)
})

test('a task that is completed or deleted before the alert sends nothing', async () => {
  const push = createPushService()
  const completed = await user.create()
  const deleted = await user.create()
  const undone = await user.create()
  await push.run()
  for (const { id } of [completed, deleted, undone]) await makeDue(id)

  await user.complete(completed.id, 'single')
  await user.complete(undone.id, 'single')
  await read(
    user.client.rpc('set_item_deleted', {
      p_item_id: deleted.id,
      p_deleted: true,
      p_expected_rev: deleted.rev,
    }),
  )
  await push.run()
  expect(push.to(phone)).toEqual([])
  expect(await getJobs(completed.id)).toEqual([])
  expect(await getJobs(deleted.id)).toEqual([])

  // Taking it back brings the alert back.
  await user.complete(undone.id, 'single', false)
  await push.run()
  expect(await getStatuses(undone.id)).toEqual(['pending'])
  await makeDue(undone.id)
  await push.run()
  expect(push.to(phone).map(({ url }) => url)).toEqual([`/items/${undone.id}`])

  // Also after it was sent, but then it does not come again.
  await user.complete(undone.id, 'single')
  await push.run()
  await user.complete(undone.id, 'single', false)
  await push.run()
  await makeDue(undone.id)
  await push.run()
  expect(push.to(phone)).toHaveLength(1)
})

test('a series whose weeks start on a Friday', async () => {
  const push = createPushService()
  const today = getLocalDate(new Date(), TIMEZONE)
  // 1 to 7 days from now. The alerts reach 35 days ahead.
  const friday = addDays(today, ((5 - getWeekday(today) + 6) % 7) + 1)
  const { id, rev } = await user.create({
    start_at: null,
    all_day: true,
    start_date: friday,
    end_date: friday,
    timezone: TIMEZONE,
    rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=FR',
    reminders: [{ type: 'all_day', days_before: 0, at_time: '09:00' }],
  })
  await push.run()
  const dates = [0, 2, 14, 16].map((days) => addDays(friday, days))
  const jobs = await getJobs(id)
  expect(jobs.slice(0, 4).map((job) => job.occurrence_key)).toEqual(dates)
  expect(jobs.slice(4).every((job) => job.occurrence_key >= addDays(friday, 28))).toBe(true)
  expect(jobs[0]).toMatchObject({ occurs_at: null, fire_at: `${friday}T02:00:00+00:00` })

  // One occurrence is completed, one moves on its own, and one is deleted.
  const [first = '', second = '', third = '', fourth = ''] = dates
  await user.complete(id, first)
  const other = addDays(second, 1)
  const edited = await read(
    user.client.rpc('edit_occurrence', {
      p_item_id: id,
      p_key: second,
      p_scope: 'this_only',
      p_expected_rev: rev + 1,
      payload: {
        title: 'Moved',
        all_day: true,
        start_at: null,
        end_at: null,
        start_date: other,
        end_date: other,
      },
    }),
  )
  const moved = edited[0]?.id ?? ''
  await read(
    user.client.rpc('delete_occurrence', {
      p_item_id: id,
      p_key: third,
      p_scope: 'this_only',
      p_expected_rev: (await user.getRow(id)).rev,
    }),
  )
  await push.run()
  expect((await getJobs(id))[0]?.occurrence_key).toBe(fourth)
  expect(await getJobs(moved)).toMatchObject([
    { occurrence_key: 'single', fire_at: `${other}T02:00:00+00:00` },
  ])

  await makeDue(id, fourth)
  await makeDue(moved)
  await push.run()
  expect(
    push
      .to(phone)
      .map(({ title, url }) => `${title} ${url}`)
      .sort(),
  ).toEqual([`Moved /items/${moved}`, `Report /items/${id}?occurrence=${fourth}`])
})

test('a second attempt goes only to the device that failed, and a gone device is removed', async () => {
  const other = await createUser()
  const good = await other.addDevice('Good')
  const flaky = await other.addDevice('Flaky')
  const gone = await other.addDevice('Gone')
  let isDown = true
  const push = createPushService((device) => {
    if (device === gone) return 410
    return device === flaky && isDown ? 500 : 201
  })
  const { id } = await other.create()
  await push.run()
  await makeDue(id)
  await push.run()
  expect(
    push
      .to(good, flaky, gone)
      .map(({ device }) => device)
      .sort(),
  ).toEqual([good, flaky, gone].sort())
  expect(await getJobs(id)).toMatchObject([{ status: 'pending', attempts: 1, last_error: '410, 500' }])
  const devices = await read(other.client.from('push_subscriptions').select('id'))
  expect(devices.map((device) => device.id).sort()).toEqual([good, flaky].sort())

  // Not before a minute has passed.
  await push.run()
  expect(push.to(flaky)).toHaveLength(1)
  isDown = false
  await makeDue(id)
  await push.run()
  await push.run()
  expect(push.to(good)).toHaveLength(1)
  expect(push.to(flaky)).toHaveLength(2)
  expect(push.to(flaky)[0]?.tag).toBe(push.to(flaky)[1]?.tag)
  expect(await getJobs(id)).toMatchObject([{ status: 'sent', attempts: 2, last_error: null }])
})

test('a task that is completed between two attempts gets no second one', async () => {
  const push = createPushService(() => 503)
  const { id } = await user.create()
  await push.run()
  await makeDue(id)
  await push.run()
  expect(await getStatuses(id)).toEqual(['pending'])
  await user.complete(id, 'single')
  await makeDue(id)
  await push.run()
  expect(push.to(phone)).toHaveLength(1)
  expect(await getJobs(id)).toEqual([])
})

test('a task that is completed while its alert is on its way gets no second attempt', async () => {
  const { id } = await user.create()
  const second = createPushService()
  const push = createPushService(async () => {
    await user.complete(id, 'single')
    // Another dispatcher builds the item while this one still waits for the push service.
    await second.run()
    return 503
  })
  await push.run()
  await makeDue(id)
  await push.run()
  expect(await getJobs(id)).toEqual([])
  expect([push.to(phone).length, second.to(phone).length]).toEqual([1, 0])
})

test('a change while the jobs are built is built in the next run', async () => {
  const push = createPushService()
  const { id } = await user.create()
  let isChanged = false
  const later = startAt(Date.now() + 5 * HOUR)
  await push.run({
    async rpc(name, args) {
      if (name === 'save_item_jobs' && args.p_item_id === id && !isChanged) {
        isChanged = true
        await user.edit(id, { start_at: later })
      }
      return server.rpc(name, args)
    },
  })
  expect(isChanged).toBe(true)
  expect(await getJobs(id)).toEqual([])
  await push.run()
  const jobs = await getJobs(id)
  expect(jobs.map((job) => new Date(job.fire_at).toISOString())).toEqual([later])
})

/** Runs one statement in its own transaction as the owner of the database. */
const runSql = (sql: string) =>
  // Without --remote this is always the local stack.
  promisify(execFile)('npx', ['supabase', 'db', 'query', '--agent', 'no', sql])

test('an attempt that fails while the item is built is not tried again', async () => {
  const push = createPushService()
  const { id } = await user.create()
  await push.run()
  await makeDue(id)
  await read(admin.rpc('claim_jobs', { p_limit: 1000 }))
  const [job] = await getJobs(id)
  expect(job?.status).toBe('processing')
  await user.complete(id, 'single')
  const { rev } = await user.getRow(id)

  // finish_job has the row until save_item_jobs waits for it.
  const lock = Math.floor(Math.random() * 1_000_000_000)
  const wait = (condition: string) => `
    for tries in 1..600 loop
      exit when exists (select from pg_locks where ${condition});
      perform pg_sleep(0.05);
    end loop;`
  await Promise.all([
    runSql(`do $$ begin
      perform public.finish_job('${job?.id ?? ''}', 1, '{}', '{}', '500', true);
      perform pg_advisory_xact_lock(${lock});
      ${wait("locktype = 'transactionid' and not granted")}
    end $$`),
    runSql(`do $$ begin
      ${wait(`locktype = 'advisory' and objid = ${lock}`)}
      perform public.save_item_jobs('${id}', ${rev}, now() + interval '35 days', '[]');
    end $$`),
  ])
  expect(await getJobs(id)).toEqual([])
}, 60_000)

test('dispatchers at the same time send everything once', async () => {
  const other = await createUser()
  const devices = [await other.addDevice('A'), await other.addDevice('B')]
  const push = createPushService(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5))
    return 201
  })
  const items = await Promise.all(
    Array.from({ length: 50 }, (_, index) => other.create({ title: `Task ${index}` })),
  )
  // Building at the same time must not make jobs twice either.
  await Promise.all([push.run(), push.run()])
  await Promise.all(items.map(({ id }) => makeDue(id)))
  await Promise.all([push.run(), push.run(), push.run()])
  const names = push.to(...devices).map(({ device, url }) => `${device} ${url}`)
  expect(names).toHaveLength(100)
  expect(new Set(names).size).toBe(100)
  const statuses = await Promise.all(items.map(({ id }) => getStatuses(id)))
  expect(statuses.flat()).toEqual(items.map(() => 'sent'))
}, 30_000)

test('nothing gets lost or doubled while items are edited all the time', async () => {
  const other = await createUser()
  const device = await other.addDevice('A')
  const push = createPushService()
  const items = await Promise.all(Array.from({ length: 12 }, () => other.create()))
  await push.run()
  const progress = { isDone: false }
  const edits = Promise.all(
    items.map(async ({ id }, index) => {
      for (let count = 0; count < 12; count += 1) {
        await other.edit(id, { title: `Task ${index} ${count}` })
        if (count === 4) await makeDue(id)
      }
    }),
  ).finally(() => {
    progress.isDone = true
  })
  while (!progress.isDone) await Promise.all([push.run(), push.run()])
  await edits
  await push.run()
  expect(
    push
      .to(device)
      .map(({ url }) => url)
      .sort(),
  ).toEqual(items.map(({ id }) => `/items/${id}`).sort())
}, 60_000)

test('a dispatcher that stopped does not keep its job for ever', async () => {
  const push = createPushService()
  const { id } = await user.create()
  await push.run()
  await makeDue(id)
  // Claimed, but never finished
  await expect(
    push.run({
      rpc: (name, args) =>
        name === 'finish_job'
          ? Promise.resolve({ data: null, error: { code: '' } })
          : server.rpc(name, args),
    }),
  ).resolves.toBeDefined()
  expect(await getStatuses(id)).toEqual(['processing'])
  await push.run()
  expect(push.to(phone)).toHaveLength(1)

  await read(
    admin
      .from('notification_jobs')
      .update({ locked_until: new Date(Date.now() - MINUTE).toISOString() })
      .eq('item_id', id)
      .select('id'),
  )
  await push.run()
  // At least once: the second one has the same tag and replaces the first.
  expect(push.to(phone).map(({ tag }) => tag)).toEqual(Array(2).fill(push.sent[0]?.tag))
  expect(await getJobs(id)).toMatchObject([{ status: 'sent', attempts: 2 }])
})

test('after a break of more than 12 hours old alerts are missed', async () => {
  const push = createPushService()
  const recent = await user.create()
  const old = await user.create()
  await push.run()
  for (const [id, hours] of [
    [recent.id, 11],
    [old.id, 13],
  ] as const) {
    const time = new Date(Date.now() - hours * HOUR).toISOString()
    await read(
      admin
        .from('notification_jobs')
        .update({ fire_at: time, next_attempt_at: time })
        .eq('item_id', id)
        .select('id'),
    )
  }
  await push.run()
  expect(push.to(phone).map(({ url }) => url)).toEqual([`/items/${recent.id}`])
  expect(await getStatuses(old.id)).toEqual(['missed'])
})

test('a new item sends nothing from before it was created', async () => {
  const push = createPushService()
  const { id } = await user.create({
    reminders: [...AT_START, { type: 'relative', minutes_before: 1440 }],
  })
  await push.run()
  expect(push.to(phone)).toEqual([])
  expect(await getJobs(id)).toHaveLength(1)
})

test('users get their own alerts, in their own timezone', async () => {
  const [first, second] = [await createUser(), await createUser()]
  const [firstDevice, secondDevice] = [await first.addDevice('A'), await second.addDevice('B')]
  await read(
    second.client
      .from('user_settings')
      .update({ timezone: 'Pacific/Kiritimati' })
      .neq('timezone', '')
      .select('timezone'),
  )
  const push = createPushService()
  const [a, b] = [await first.create({ title: 'A' }), await second.create({ title: 'B' })]
  await push.run()
  await makeDue(a.id)
  await makeDue(b.id)
  await push.run()
  expect(push.to(firstDevice).map(({ title }) => title)).toEqual(['A'])
  expect(push.to(secondDevice).map(({ title }) => title)).toEqual(['B'])
  const clock = (timeZone: string, { start_at }: typeof a) =>
    new Date(start_at ?? '').toLocaleTimeString('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
    })
  expect(push.to(firstDevice)[0]?.body).toContain(`at ${clock(TIMEZONE, a)}`)
  expect(push.to(secondDevice)[0]?.body).toContain(`at ${clock('Pacific/Kiritimati', b)}`)
})

test('without a device the alert fails at once', async () => {
  const other = await createUser()
  const push = createPushService()
  const { id } = await other.create()
  await push.run()
  await makeDue(id)
  await push.run()
  expect(await getJobs(id)).toMatchObject([{ status: 'failed', last_error: 'no_device' }])
})
