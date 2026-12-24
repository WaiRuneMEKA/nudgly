import assert from 'node:assert/strict'
import {
  deliver,
  isAllowedEndpoint,
  readVapidKeys,
  sendPush,
  toDeclarativeMessage,
  type PushMessage,
  type StoredSubscription,
} from './push.ts'
import { createDevice, createVapidKeys, fromBase64Url, verifyVapid } from './testKit.ts'

const APPLE = 'https://web.push.apple.com/device'
const message: PushMessage = {
  title: 'Nudgly',
  body: 'ทดสอบ and a test',
  url: '/tasks',
  tag: 'test',
}

interface SentRequest {
  url: string
  init: RequestInit
}

/** Stands in for the push services: records requests and answers by URL. */
function fakePushService(answer: (url: string) => Response | Promise<Response>) {
  const requests: SentRequest[] = []
  const fakeFetch = (input: string | URL | Request, init: RequestInit = {}) => {
    const url = input instanceof Request ? input.url : String(input)
    requests.push({ url, init })
    return Promise.resolve(answer(url))
  }
  return { requests, fetch: fakeFetch as typeof fetch }
}

Deno.test('only known push services are allowed', () => {
  for (const endpoint of [
    'https://web.push.apple.com/abc',
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://db5p.notify.windows.com/w/?token=abc',
  ]) {
    assert.equal(isAllowedEndpoint(endpoint), true, endpoint)
  }
  for (const endpoint of [
    'http://web.push.apple.com/abc',
    'https://push.apple.com/abc',
    'https://evilpush.apple.com.example/abc',
    'https://evil-push.apple.com/abc',
    'https://web.push.apple.com.example/abc',
    'https://sub.fcm.googleapis.com/abc',
    'https://user@web.push.apple.com/abc',
    'https://web.push.apple.com:8443/abc',
    'https://web.push.apple.com@example.com/abc',
    'https://example.com/web.push.apple.com',
    'https://127.0.0.1/abc',
    'https://localhost/abc',
    'not a url',
    '',
  ]) {
    assert.equal(isAllowedEndpoint(endpoint), false, endpoint)
  }
})

Deno.test('the device can decrypt the message and the VAPID token is valid', async () => {
  const vapid = await createVapidKeys()
  const device = await createDevice('a', APPLE)
  const service = fakePushService(() => new Response(null, { status: 201 }))

  const results = await sendPush([device.subscription], message, {
    vapid,
    ttlSeconds: 120,
    fetch: service.fetch,
  })

  assert.deepEqual(results, [{ id: 'a', status: 201 }])
  const [{ url, init }] = service.requests
  assert.equal(url, APPLE)
  assert.equal(init.method, 'POST')
  assert.equal(init.redirect, 'manual')
  const headers = new Headers(init.headers)
  assert.equal(headers.get('ttl'), '120')
  assert.equal(headers.get('urgency'), 'high')
  assert.equal(headers.get('content-encoding'), 'aes128gcm')
  // Two content types would show up here as one value with a comma.
  assert.equal(headers.get('content-type'), 'application/notification+json')

  const body = init.body as Uint8Array
  assert.ok(body.byteLength <= 4096)
  assert.equal(
    await device.decrypt(body),
    '{"web_push":8030,"notification":{"title":"Nudgly","body":"ทดสอบ and a test",' +
      '"navigate":"https://nudgly.vercel.app/tasks","tag":"test"}}',
  )

  const claims = await verifyVapid(headers.get('authorization') ?? '', vapid.publicKey)
  assert.equal(claims.aud, 'https://web.push.apple.com')
  assert.equal(claims.sub, 'https://nudgly.example')
  const hoursLeft = (claims.exp - Date.now() / 1000) / 3600
  assert.ok(hoursLeft > 0 && hoursLeft < 24, `expires in ${hoursLeft} hours`)
})

Deno.test('a link stays inside the app', async () => {
  const navigate = (url: string) =>
    (JSON.parse(toDeclarativeMessage({ ...message, url })) as { notification: { navigate: string } })
      .notification.navigate
  assert.equal(navigate('/'), 'https://nudgly.vercel.app/')
  assert.equal(navigate('/item/1?x=2#y'), 'https://nudgly.vercel.app/item/1?x=2#y')

  const vapid = await createVapidKeys()
  const device = await createDevice('a', APPLE)
  const service = fakePushService(() => new Response(null, { status: 201 }))
  for (const url of [
    'https://example.com/tasks',
    '//example.com',
    '/\\example.com',
    '/.//example.com',
    'tasks',
    '',
  ]) {
    await assert.rejects(
      sendPush([device.subscription], { ...message, url }, { vapid, fetch: service.fetch }),
      /inside the app/,
      url,
    )
  }
  assert.equal(service.requests.length, 0)
})

Deno.test('a blocked endpoint or a bad key never causes a request', async () => {
  const vapid = await createVapidKeys()
  const blocked = await createDevice('blocked', 'https://example.com/hook')
  const broken = await createDevice('broken', APPLE)
  const service = fakePushService(() => new Response(null, { status: 201 }))

  const results = await sendPush(
    [blocked.subscription, { ...broken.subscription, auth: 'AAAA' }],
    message,
    { vapid, fetch: service.fetch },
  )

  assert.deepEqual(results, [
    { id: 'blocked', status: 'blocked_endpoint' },
    { id: 'broken', status: 'encryption_failed' },
  ])
  assert.equal(service.requests.length, 0)
})

Deno.test('a message over the size limit is not sent', async () => {
  const vapid = await createVapidKeys()
  const device = await createDevice('a', APPLE)
  const service = fakePushService(() => new Response(null, { status: 201 }))
  const [result] = await sendPush([device.subscription], { ...message, body: 'x'.repeat(4096) }, {
    vapid,
    fetch: service.fetch,
  })
  assert.notEqual(result.status, 201)
  assert.equal(service.requests.length, 0)
})

Deno.test('one slow or unreachable device does not affect the others', async () => {
  const vapid = await createVapidKeys()
  const devices = await Promise.all(
    ['slow', 'down', 'fine'].map((id) => createDevice(id, `${APPLE}/${id}`)),
  )
  const fakeFetch = (url: string, init: RequestInit) => {
    if (url.endsWith('down')) return Promise.reject(new TypeError('connection refused'))
    if (url.endsWith('fine')) return Promise.resolve(new Response(null, { status: 201 }))
    return new Promise<Response>((_, reject) => {
      const signal = init.signal
      signal?.addEventListener('abort', () => {
        reject(signal.reason as Error)
      })
    })
  }

  const results = await sendPush(
    devices.map((device) => device.subscription),
    message,
    { vapid, timeoutMs: 20, fetch: fakeFetch as typeof fetch },
  )
  assert.deepEqual(results, [
    { id: 'slow', status: 'timeout' },
    { id: 'down', status: 'network_error' },
    { id: 'fine', status: 201 },
  ])
})

Deno.test('delivery deletes 404 and 410, records success and counts failures', async () => {
  const vapid = await createVapidKeys()
  const statuses = [201, 404, 410, 403, 429, 429, 302]
  const devices = await Promise.all(
    statuses.map((status, index) => createDevice(`${index}`, `${APPLE}/${status}`)),
  )
  const service = fakePushService(
    (url) => new Response(null, { status: Number(url.split('/').at(-1)) }),
  )
  const removed: string[] = []
  const succeeded: string[] = []

  const summary = await deliver(
    devices.map((device) => device.subscription),
    message,
    {
      remove: (ids) => Promise.resolve(void removed.push(...ids)),
      markSuccess: (ids) => Promise.resolve(void succeeded.push(...ids)),
    },
    { vapid, fetch: service.fetch },
  )

  assert.deepEqual(removed, ['1', '2'])
  assert.deepEqual(succeeded, ['0'])
  assert.deepEqual(summary, {
    total: 7,
    sent: 1,
    removed: 2,
    failures: { 302: 1, 403: 1, 404: 1, 410: 1, 429: 2 },
  })
  assert.equal(JSON.stringify(summary).includes('apple'), false)
})

Deno.test('without subscriptions nothing is sent or written', async () => {
  const fail = () => Promise.reject(new Error('must not be called'))
  const none: StoredSubscription[] = []
  const summary = await deliver(none, message, { remove: fail, markSuccess: fail }, {
    vapid: await createVapidKeys(),
    fetch: fail,
  })
  assert.deepEqual(summary, { total: 0, sent: 0, removed: 0, failures: {} })
})

Deno.test('VAPID settings are checked before use', () => {
  const env: Record<string, string> = {
    VAPID_SUBJECT: 'https://nudgly.example',
    VAPID_PUBLIC_KEY: 'B'.repeat(87),
    VAPID_PRIVATE_KEY: 'a'.repeat(43),
  }
  const read = (values: Record<string, string>) => readVapidKeys((name) => values[name])
  assert.deepEqual(read(env), {
    subject: 'https://nudgly.example',
    publicKey: 'B'.repeat(87),
    privateKey: 'a'.repeat(43),
  })
  assert.throws(() => read({ ...env, VAPID_PRIVATE_KEY: '' }), /VAPID_PRIVATE_KEY is not set/)
  assert.throws(() => read({ ...env, VAPID_PUBLIC_KEY: 'short' }), /VAPID_PUBLIC_KEY is not a/)
  assert.throws(() => read({ ...env, VAPID_SUBJECT: 'nudgly.example' }), /VAPID_SUBJECT must be/)
  assert.throws(() => read({ ...env, VAPID_SUBJECT: 'http://nudgly.example' }), /VAPID_SUBJECT/)
})

Deno.test('the test helper reads unpadded base64url', () => {
  assert.deepEqual([...fromBase64Url('-_8')], [251, 255])
})
