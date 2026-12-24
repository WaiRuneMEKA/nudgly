import assert from 'node:assert/strict'
import { createDevice, fakeBackend } from '../_shared/testKit.ts'
import dispatch from './index.ts'

const ENDPOINT = 'https://web.push.apple.com/device'
const SECRET = 'correct-secret'

/** Calls the real handler and returns what it did. */
async function call(configured: string | undefined, given?: string, method = 'POST') {
  const { subscription } = await createDevice('a', ENDPOINT)
  const backend = await fakeBackend([subscription])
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

Deno.test('dispatch: the right secret sends to every device', async () => {
  const { status, body, pushes, database } = await call(SECRET, SECRET)
  assert.equal(status, 200)
  assert.deepEqual(body, { total: 1, sent: 1, removed: 0, failures: {} })
  assert.deepEqual(pushes, [ENDPOINT])
  assert.deepEqual(
    database.map(({ request }) => request),
    ['GET /rest/v1/push_subscriptions', 'PATCH /rest/v1/push_subscriptions'],
  )
})

Deno.test('dispatch: only POST is allowed', async () => {
  const { status, pushes } = await call(SECRET, SECRET, 'GET')
  assert.equal(status, 405)
  assert.deepEqual(pushes, [])
})
