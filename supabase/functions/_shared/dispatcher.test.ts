// What the dispatcher does without a database. tests/db/dispatch.test.ts runs it against a real one.
import assert from 'node:assert/strict'
import { dispatch, type DispatchClient } from './dispatcher.ts'
import type { PushMessage, PushStatus } from './pushTypes.ts'

const NOW = new Date('2026-12-28T01:00:30Z')
const TITLE = 'Secret title'
const TIMED = {
  kind: 'task',
  all_day: false,
  start_at: '2026-12-28T02:00:00+00:00',
  end_at: null,
  start_date: null,
  end_date: null,
  timezone: 'Asia/Bangkok',
  rrule: null as string | null,
  deleted_at: null,
}
const ALL_DAY = { ...TIMED, all_day: true, start_at: null, start_date: '2026-12-27', end_date: '2026-12-27' }
const NO_TIMES = { minutes_before: null, days_before: null, at_time: null, remind_at: null }
const HOUR_BEFORE = { ...NO_TIMES, type: 'relative', minutes_before: 60 }
const AT_NINE = { ...NO_TIMES, type: 'all_day', days_before: 0, at_time: '09:00:00' }

const toBuild = (id: string, fields: object = {}) => ({
  ...TIMED,
  id,
  rev: 1,
  reminders: [HOUR_BEFORE],
  states: [],
  ...fields,
})
const toSend = (id: string, fields: object = {}) => ({
  id,
  attempt: 1,
  item_id: 'item',
  occurrence_key: 'single',
  fire_at: '2026-12-28T01:00:00+00:00',
  title: TITLE,
  category: 'Homework',
  timezone: 'Asia/Bangkok',
  item: TIMED,
  subscriptions: [{ id: 'phone', endpoint: 'https://secret.example', p256dh: '', auth: '' }],
  ...fields,
})

type Args = Record<string, unknown>
type Answer = (args: Args, count: number) => unknown

/** Runs the dispatcher with these answers of the database and collects everything it does. */
async function run(
  answers: Record<string, Answer>,
  answerPush: (id: string) => PushStatus = () => 201,
  now: () => Date = () => NOW,
) {
  const calls: { name: string; args: Args }[] = []
  const messages: PushMessage[] = []
  const client: DispatchClient = {
    rpc(name, args) {
      const count = calls.filter((call) => call.name === name).length
      calls.push({ name, args })
      const data = answers[name]?.(args, count)
      if (data instanceof Error) return Promise.resolve({ data: null, error: { code: data.message } })
      return Promise.resolve({ data: data ?? (name === 'save_item_jobs' ? true : []), error: null })
    },
  }
  const logged: string[] = []
  const original = console.error
  console.error = (...args: unknown[]) => logged.push(args.join(' '))
  try {
    const summary = await dispatch({
      client,
      now,
      send(subscriptions, message) {
        messages.push(message)
        return Promise.resolve(subscriptions.map(({ id }) => ({ id, status: answerPush(id) })))
      },
    })
    const argsOf = (wanted: string) => calls.filter(({ name }) => name === wanted).map(({ args }) => args)
    return { summary, messages, logged: logged.join('\n'), calls, argsOf }
  } finally {
    console.error = original
  }
}

const once = (rows: unknown[]): Answer => (_, count) => (count === 0 ? rows : [])

Deno.test('jobs are built from 12 hours ago to 35 days ahead', async () => {
  const daily = toBuild('daily', { start_at: '2026-12-01T02:00:00+00:00', rrule: 'FREQ=DAILY' })
  const { argsOf } = await run({ get_items_to_build: once([daily]) })
  const [{ p_alerts, ...rest }] = argsOf('save_item_jobs')
  assert.deepEqual(rest, { p_item_id: 'daily', p_rev: 1, p_built_until: '2027-02-01T01:00:30.000Z' })
  const alerts = p_alerts as Args[]
  assert.equal(alerts.length, 36)
  assert.deepEqual(alerts[0], {
    occurrence_key: '2026-12-28',
    occurs_at: '2026-12-28T02:00:00.000Z',
    fire_at: '2026-12-28T01:00:00.000Z',
  })
  assert.equal(alerts.at(-1)?.occurrence_key, '2027-02-01')
})

Deno.test('a whole day is no moment', async () => {
  const item = toBuild('day', { ...ALL_DAY, start_date: '2026-12-28', end_date: '2026-12-28', reminders: [AT_NINE] })
  const { argsOf } = await run({ get_items_to_build: once([item]) })
  assert.deepEqual(argsOf('save_item_jobs')[0].p_alerts, [
    { occurrence_key: 'single', occurs_at: null, fire_at: '2026-12-28T02:00:00.000Z' },
  ])
})

Deno.test('an item that cannot be built does not stop the others, and its title stays secret', async () => {
  const pages = [
    Array.from({ length: 100 }, (_, index) =>
      toBuild(`a${index}`, index === 0 ? { title: TITLE, rrule: 'FREQ=SECRETLY' } : {})),
    [toBuild('b0'), toBuild('b1')],
  ]
  const { summary, logged, argsOf } = await run({
    get_items_to_build: (_, count) => pages[count] ?? [],
    save_item_jobs: ({ p_item_id }) => (p_item_id === 'b0' ? new Error('57014') : p_item_id !== 'a5'),
  })
  assert.deepEqual(argsOf('get_items_to_build').map(({ p_after }) => p_after), [null, 'a99'])
  assert.deepEqual([summary.built, summary.changed, summary.broken], [99, 1, 2])
  assert.match(logged, /RangeError/)
  assert.match(logged, /save_item_jobs failed \(57014\)/)
  assert.equal(logged.includes('SECRETLY'), false)
  assert.equal(argsOf('claim_jobs').length, 1)
})

Deno.test('the message has the words, the link and the tag of the occurrence', async () => {
  const series = { ...TIMED, start_at: '2026-12-21T02:00:00+00:00', rrule: 'FREQ=WEEKLY;BYDAY=MO' }
  const { messages } = await run({
    claim_jobs: once([
      toSend('1', { item: series, occurrence_key: '2027-01-04' }),
      toSend('2', { item: ALL_DAY, timezone: 'America/New_York' }),
      toSend('3', { item: { ...TIMED, start_at: null } }),
    ]),
  })
  const tag = (key: string) => `alert item ${key} ${Date.parse('2026-12-28T01:00:00Z')}`
  assert.deepEqual(messages, [
    {
      title: TITLE,
      body: 'Homework · Due Mon, Jan 4, 2027 at 09:00',
      url: '/items/item?occurrence=2027-01-04',
      tag: tag('2027-01-04'),
    },
    { title: TITLE, body: 'Homework · Due today', url: '/items/item', tag: tag('single') },
    { title: TITLE, body: 'Homework', url: '/items/item', tag: tag('single') },
  ])
})

Deno.test('each answer of the push service leads to the right result', async () => {
  const cases: [PushStatus[], Args][] = [
    [[201], { p_delivered: ['0'], p_gone: [], p_error: null, p_can_retry: false }],
    [[201, 500], { p_delivered: ['0'], p_gone: [], p_error: '500', p_can_retry: true }],
    [[404, 410], { p_delivered: [], p_gone: ['0', '1'], p_error: '404, 410', p_can_retry: false }],
    [[429, 403, 403], { p_delivered: [], p_gone: [], p_error: '403, 429', p_can_retry: true }],
    [['timeout'], { p_delivered: [], p_gone: [], p_error: 'timeout', p_can_retry: true }],
    [['network_error'], { p_delivered: [], p_gone: [], p_error: 'network_error', p_can_retry: true }],
    [
      [400, 413, 302, 'blocked_endpoint', 'encryption_failed'],
      {
        p_delivered: [],
        p_gone: [],
        p_error: '302, 400, 413, blocked_endpoint, encryption_failed',
        p_can_retry: false,
      },
    ],
    [[], { p_delivered: [], p_gone: [], p_error: null, p_can_retry: false }],
  ]
  for (const [statuses, expected] of cases) {
    const subscriptions = statuses.map((_, index) => ({ id: `${index}`, endpoint: '', p256dh: '', auth: '' }))
    const { argsOf } = await run(
      { claim_jobs: once([toSend('job', { attempt: 2, subscriptions })]) },
      (id) => statuses[Number(id)],
    )
    assert.deepEqual(argsOf('finish_job'), [{ p_job_id: 'job', p_attempt: 2, ...expected }])
  }
})

Deno.test('one job that fails does not stop the others and logs nothing private', async () => {
  const { summary, logged, argsOf } = await run({
    claim_jobs: once([toSend('bad', { item: { ...TIMED, timezone: TITLE } }), toSend('good')]),
    finish_job: ({ p_job_id }) => (p_job_id === 'good' ? 'sent' : 'pending'),
  })
  const bad = argsOf('finish_job').find(({ p_job_id }) => p_job_id === 'bad')
  assert.deepEqual([bad?.p_delivered, bad?.p_error, bad?.p_can_retry], [[], 'internal_error', true])
  assert.deepEqual([summary.claimed, summary.sent, summary.retrying], [2, 1, 1])
  assert.equal(/secret/i.test(logged), false)
})

Deno.test('storing a result is tried again without sending again', async () => {
  const { summary, messages, argsOf } = await run({
    claim_jobs: once([toSend('job')]),
    finish_job: (_, count) => (count < 2 ? new Error('') : 'sent'),
  })
  assert.equal(argsOf('finish_job').length, 3)
  assert.equal(messages.length, 1)
  assert.equal(summary.sent, 1)

  const lost = await run({ claim_jobs: once([toSend('job')]), finish_job: () => new Error('57P01') })
  assert.equal(lost.messages.length, 1)
  assert.match(lost.logged, /finish_job failed \(57P01\)/)
})

Deno.test('it stops in time, but building never keeps it from sending', async () => {
  let clock = NOW.getTime()
  const { argsOf, summary } = await run(
    {
      // Never comes to an end by itself.
      get_items_to_build: () => {
        clock += 4_000
        return Array.from({ length: 100 }, (_, index) => toBuild(`${index}`))
      },
      claim_jobs: () => {
        clock += 4_000
        return [toSend('job')]
      },
    },
    () => 201,
    () => new Date(clock),
  )
  assert.equal(argsOf('get_items_to_build').length, 3)
  assert.equal(argsOf('claim_jobs').length, 2)
  assert.equal(summary.claimed, 2)
})

Deno.test('300 items are built at most, but broken ones never keep out those behind them', async () => {
  const items = Array.from({ length: 1000 }, (_, index) =>
    toBuild(`${index}`.padStart(4, '0'), index < 355 ? { rrule: 'BROKEN' } : {}))
  const { summary, argsOf } = await run({
    get_items_to_build: ({ p_after, p_limit }) =>
      items.filter(({ id }) => p_after === null || id > String(p_after)).slice(0, Number(p_limit)),
    claim_jobs: once([toSend('job')]),
  })
  assert.deepEqual([summary.broken, summary.built, summary.claimed], [355, 300, 1])
  assert.deepEqual(
    argsOf('save_item_jobs').map(({ p_item_id }) => p_item_id),
    items.slice(355, 655).map(({ id }) => id),
  )
})
