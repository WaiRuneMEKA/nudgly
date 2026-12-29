import assert from 'node:assert/strict'
import { createDevice, fakeBackend } from '../_shared/testKit.ts'
import dispatch from './index.ts'

const ENDPOINT = 'https://web.push.apple.com/device'
const SECRET = 'correct-secret'

const ITEM_ID = '20000000-0000-4000-8000-000000000001'
const TITLE = 'ส่งรายงาน'

/** Calls the real handler with one item to build and one job that is due, and returns what it did. */
async function call(
  configured: string | undefined,
  given?: string,
  { method = 'POST', withVapid = true, answers = {} as Record<string, unknown[]> } = {},
) {
  const device = await createDevice('a', ENDPOINT)
  const item = {
    kind: 'task',
    all_day: false,
    start_at: '2026-12-28T02:00:00+00:00',
    end_at: null,
    start_date: null,
    end_date: null,
    timezone: 'Asia/Bangkok',
    rrule: null,
    deleted_at: null,
  }
  const job = {
    id: 'job',
    attempt: 1,
    item_id: ITEM_ID,
    occurrence_key: 'single',
    fire_at: '2026-12-28T01:00:00+00:00',
    title: TITLE,
    category: 'Homework',
    timezone: 'Asia/Bangkok',
    item,
    subscriptions: [device.subscription],
  }
  const backend = await fakeBackend([], {
    get_items_to_build: [[{ ...item, id: ITEM_ID, rev: 3, reminders: [], states: [] }]],
    save_item_jobs: [true],
    claim_jobs: [[job], []],
    finish_job: ['sent'],
    ...answers,
  })
  if (!withVapid) Deno.env.delete('VAPID_PRIVATE_KEY')
  if (configured === undefined) Deno.env.delete('DISPATCH_SECRET')
  else Deno.env.set('DISPATCH_SECRET', configured)
  try {
    const headers: Record<string, string> = given === undefined ? {} : { 'x-dispatch-secret': given }
    const response = await dispatch.fetch(
      new Request('https://project.supabase.example/functions/v1/dispatch', { method, headers }),
    )
    const body = (await response.json()) as Record<string, unknown>
    return { status: response.status, body, ...backend }
  } finally {
    backend.restore()
    Deno.env.delete('DISPATCH_SECRET')
  }
}

Deno.test('dispatch: a missing or wrong secret gets 401 and nothing happens', async () => {
  for (const given of [undefined, '', 'wrong-secret']) {
    const { status, pushes, database } = await call(SECRET, given)
    assert.equal(status, 401, given)
    assert.deepEqual(pushes, [])
    assert.deepEqual(database, [])
  }
})

Deno.test('dispatch: without a configured secret it answers 500 and nothing happens', async () => {
  const original = console.error
  const logged: unknown[] = []
  console.error = (...args: unknown[]) => logged.push(...args)
  try {
    const { status, pushes, database } = await call(undefined, '')
    assert.equal(status, 500)
    assert.deepEqual(pushes, [])
    assert.deepEqual(database, [])
    assert.match(String(logged[0]), /DISPATCH_SECRET is not set/)
  } finally {
    console.error = original
  }
})

Deno.test('dispatch: builds first, then sends what is due and answers with numbers only', async () => {
  const { status, body, pushes, rpcCalls } = await call(SECRET, SECRET)
  assert.equal(status, 200)
  assert.deepEqual(body, {
    built: 1,
    changed: 0,
    broken: 0,
    claimed: 1,
    sent: 1,
    retrying: 0,
    failed: 0,
  })
  assert.deepEqual(pushes, [ENDPOINT])
  assert.deepEqual(
    rpcCalls.map(({ name }) => name),
    ['get_items_to_build', 'save_item_jobs', 'claim_jobs', 'finish_job', 'claim_jobs'],
  )
  assert.deepEqual(rpcCalls[3].args, {
    p_job_id: 'job',
    p_attempt: 1,
    p_delivered: ['a'],
    p_gone: [],
    p_error: null,
    p_can_retry: false,
  })
})

Deno.test('dispatch: only POST is allowed', async () => {
  const { status, pushes, rpcCalls } = await call(SECRET, SECRET, { method: 'GET' })
  assert.equal(status, 405)
  assert.deepEqual(pushes, [])
  assert.deepEqual(rpcCalls, [])
})

Deno.test('dispatch: when it cannot work, it answers 500 and claims nothing', async () => {
  const original = console.error
  const logged: unknown[] = []
  console.error = (...args: unknown[]) => logged.push(...args)
  try {
    const noKeys = await call(SECRET, SECRET, { withVapid: false })
    assert.equal(noKeys.status, 500)
    assert.deepEqual(noKeys.rpcCalls, [])

    const failure = () => Response.json({ code: 'XX000', message: `Broken: ${TITLE}` }, { status: 500 })
    const noDatabase = await call(SECRET, SECRET, {
      answers: { get_items_to_build: [failure(), failure(), failure(), failure()] },
    })
    assert.equal(noDatabase.status, 500)
    assert.deepEqual(noDatabase.body, { error: 'internal_error' })
    assert.deepEqual(noDatabase.pushes, [])
  } finally {
    console.error = original
  }
  assert.match(logged.join(), /VAPID_PRIVATE_KEY is not set/)
  assert.match(logged.join(), /get_items_to_build failed \(XX000\)/)
  assert.equal(logged.join().includes(TITLE), false)
})
