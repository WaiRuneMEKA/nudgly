import assert from 'node:assert/strict'
import { createDevice, fakeBackend, type FakeBackend } from '../_shared/testKit.ts'
import sendTestPush from './index.ts'

const ENDPOINT = 'https://web.push.apple.com/device'

/** Calls the real handler with the token that the callback makes, and returns what it did. */
async function call(getToken: (backend: FakeBackend) => Promise<string | null>) {
  const { subscription } = await createDevice('a', ENDPOINT)
  const backend = await fakeBackend([subscription])
  try {
    const token = await getToken(backend)
    const response = await sendTestPush.fetch(
      new Request('https://project.supabase.example/functions/v1/send-test-push', {
        method: 'POST',
        headers: token === null ? {} : { authorization: `Bearer ${token}` },
      }),
    )
    const text = await response.text()
    return { status: response.status, text, token, ...backend }
  } finally {
    backend.restore()
  }
}

Deno.test('send-test-push: without a token it answers 401 and nothing happens', async () => {
  const { status, pushes, database } = await call(() => Promise.resolve(null))
  assert.equal(status, 401)
  assert.deepEqual(pushes, [])
  assert.deepEqual(database, [])
})

Deno.test('send-test-push: a forged token gets 401 and nothing happens', async () => {
  // Signed correctly, but with a key that the project does not know.
  const stranger = await fakeBackend([])
  stranger.restore()
  const { status, pushes, database } = await call(() => stranger.createToken())
  assert.equal(status, 401)
  assert.deepEqual(pushes, [])
  assert.deepEqual(database, [])
})

Deno.test('send-test-push: a signed-in user reaches the own devices', async () => {
  const { status, text, token, pushes, database } = await call((backend) => backend.createToken())
  assert.equal(status, 200)
  assert.deepEqual(JSON.parse(text), { total: 1, sent: 1, removed: 0, failures: {} })
  assert.equal(text.includes('push.apple.com'), false)
  assert.deepEqual(pushes, [ENDPOINT])
  // The list is read as the user, so that row level security applies.
  assert.deepEqual(database[0], {
    request: 'GET /rest/v1/push_subscriptions',
    authorization: `Bearer ${token}`,
  })
})
