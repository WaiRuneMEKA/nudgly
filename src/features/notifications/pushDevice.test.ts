import { beforeEach, expect, test, vi } from 'vitest'
import type { AppClient } from '../../lib/supabase'
import { stubMatchMedia } from '../../test/matchMedia'
import { createPushDevice } from './pushDevice'

const KEY = `B${'A'.repeat(86)}`
const OTHER_KEY = `C${'A'.repeat(86)}`

function toBytes(key: string) {
  return Uint8Array.from(atob(key), (char) => char.charCodeAt(0))
}

interface Row {
  id: string
  endpoint: string
  p256dh: string
  auth: string
  device_name?: string
  created_at?: string
  last_success_at?: string | null
}

/** A browser with one installed service worker, and a database, that write down what happens. */
function setup({
  permission = 'granted',
  dbError = false,
}: { permission?: NotificationPermission; dbError?: boolean } = {}) {
  const steps: string[] = []
  const rows: Row[] = []
  const state = { permission, subscription: null as PushSubscription | null, online: true, dbError }

  function createSubscription(id: string, key: string) {
    const endpoint = `https://web.push.apple.com/${id}`
    return {
      endpoint,
      options: { applicationServerKey: toBytes(key).buffer, userVisibleOnly: true },
      toJSON: () => ({ endpoint, keys: { p256dh: `p-${id}`, auth: `a-${id}` } }),
      unsubscribe: () => {
        steps.push('unsubscribe')
        state.subscription = null
        return Promise.resolve(true)
      },
    } as unknown as PushSubscription
  }

  const shown: { tag: string }[] = []
  const registration = {
    getNotifications: () => Promise.resolve(shown),
    pushManager: {
      getSubscription: () => Promise.resolve(state.subscription),
      subscribe: ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
        steps.push('subscribe')
        if (!state.subscription) {
          state.subscription = createSubscription('new', KEY)
          expect([...applicationServerKey]).toEqual([...toBytes(KEY)])
        }
        return Promise.resolve(state.subscription)
      },
    },
  }
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)',
    maxTouchPoints: 5,
    standalone: true,
    get onLine() {
      return state.online
    },
    serviceWorker: {
      getRegistration: () => Promise.resolve(registration),
      ready: Promise.resolve(registration),
    },
  })
  vi.stubGlobal('PushManager', vi.fn())
  vi.stubGlobal('Notification', {
    get permission() {
      return state.permission
    },
    requestPermission: () => {
      steps.push('ask')
      if (state.permission === 'default') state.permission = 'granted'
      return Promise.resolve(state.permission)
    },
  })
  stubMatchMedia({})

  const answer = <T>(step: string, run: () => T) => {
    steps.push(step)
    if (state.dbError) return Promise.resolve({ data: null, error: { code: 'x' } })
    return Promise.resolve({ data: run(), error: null })
  }
  const client = {
    from: () => ({
      select: () => answer('db: select', () => [...rows]),
      upsert: (row: Omit<Row, 'id'>, options: { onConflict: string }) =>
        answer(`db: upsert by ${options.onConflict}`, () => {
          const index = rows.findIndex(({ endpoint }) => endpoint === row.endpoint)
          rows.splice(index < 0 ? rows.length : index, 1, { ...row, id: `id-${rows.length}` })
        }),
      delete: () => ({
        eq: (_column: string, id: string) =>
          answer('db: delete', () => {
            rows.splice(
              rows.findIndex((row) => row.id === id),
              1,
            )
          }),
      }),
    }),
    functions: { invoke: vi.fn() },
  }
  const push = createPushDevice(client as unknown as AppClient, KEY)
  return { push, client, steps, rows, state, createSubscription, shown }
}

beforeEach(() => {
  localStorage.clear()
})

test('enabling asks for permission synchronously, then subscribes and saves', async () => {
  const { push, steps, rows } = setup({ permission: 'default' })
  expect(await push.getState()).toEqual({ kind: 'off' })
  expect(steps).toEqual([])

  const enabling = push.enable()
  // iOS only accepts the question while the tap is being handled.
  expect(steps).toEqual(['ask'])
  expect(await enabling).toBe('enabled')
  expect(steps).toEqual(['ask', 'subscribe', 'db: upsert by endpoint'])
  expect(rows).toEqual([
    {
      id: 'id-0',
      endpoint: 'https://web.push.apple.com/new',
      p256dh: 'p-new',
      auth: 'a-new',
      device_name: 'iPhone',
    },
  ])
  expect(await push.getState()).toEqual({ kind: 'on', isVerified: true })
})

test('without permission nothing is subscribed', async () => {
  const { push, steps } = setup({ permission: 'denied' })
  expect(await push.enable()).toBe('not-allowed')
  expect(steps).toEqual(['ask'])
  expect(await push.getState()).toEqual({ kind: 'blocked' })
})

test('turning off deletes the row before unsubscribing, and is remembered', async () => {
  const { push, steps, rows } = setup()
  await push.enable()
  rows.push({ id: 'mac', endpoint: 'https://web.push.apple.com/mac', p256dh: 'p', auth: 'a' })
  steps.length = 0

  await push.turnOff()
  expect(steps).toEqual(['db: select', 'db: delete', 'unsubscribe'])
  expect(rows.map(({ id }) => id)).toEqual(['mac'])
  expect(await push.getState()).toEqual({ kind: 'off' })

  expect(await push.enable()).toBe('enabled')
  expect(await push.getState()).toEqual({ kind: 'on', isVerified: true })
})

test('a try whose saving failed does not count as on without an answer', async () => {
  const { push, state } = setup()
  state.dbError = true
  expect(await push.enable()).toBe('failed')
  expect(await push.getState()).toEqual({ kind: 'broken', reason: 'not-saved' })
  state.dbError = false
  expect(await push.enable()).toBe('enabled')
  state.dbError = true
  expect(await push.getState()).toEqual({ kind: 'on', isVerified: false })
})

test('signing out turns them off too, but not on purpose', async () => {
  const { push } = setup()
  await push.enable()
  expect(push.wasTurnedOff()).toBe(false)
  await push.turnOff('sign-out')
  expect(await push.getState()).toEqual({ kind: 'off' })
  expect(push.wasTurnedOff()).toBe(false)

  await push.turnOff()
  expect(push.wasTurnedOff()).toBe(true)
  await push.turnOff('sign-out')
  expect(push.wasTurnedOff()).toBe(true)
  await push.enable()
  expect(push.wasTurnedOff()).toBe(false)
})

test('turning off works offline', async () => {
  const { push, steps, state } = setup()
  await push.enable()
  steps.length = 0
  state.online = false
  await push.turnOff()
  expect(steps).toEqual(['unsubscribe'])
  expect(await push.getState()).toEqual({ kind: 'off' })
})

test('turning off still unsubscribes when the database does not answer', async () => {
  const { push, steps, state } = setup()
  await push.enable()
  steps.length = 0
  state.dbError = true
  await push.turnOff()
  expect(steps).toEqual(['db: select', 'unsubscribe'])
})

test('notices a lost subscription, a missing row and an unreachable database', async () => {
  const { push, rows, state } = setup()
  expect(await push.getState()).toEqual({ kind: 'broken', reason: 'no-subscription' })

  await push.enable()
  const [row] = rows.splice(0)
  expect(await push.getState()).toEqual({ kind: 'broken', reason: 'not-saved' })
  if (row) rows.push({ ...row, auth: 'different' })
  expect(await push.getState()).toEqual({ kind: 'broken', reason: 'not-saved' })

  state.dbError = true
  expect(await push.getState()).toEqual({ kind: 'on', isVerified: false })
})

test('replaces a subscription that was made with another key', async () => {
  const { push, rows, state, steps, createSubscription } = setup()
  state.subscription = createSubscription('old', OTHER_KEY)
  rows.push({ id: 'old', endpoint: state.subscription.endpoint, p256dh: 'p-old', auth: 'a-old' })
  expect(await push.getState()).toEqual({ kind: 'broken', reason: 'key-changed' })

  expect(await push.enable()).toBe('enabled')
  expect(steps.slice(-5)).toEqual([
    'db: select',
    'db: delete',
    'unsubscribe',
    'subscribe',
    'db: upsert by endpoint',
  ])
  expect(rows.map(({ endpoint }) => endpoint)).toEqual(['https://web.push.apple.com/new'])
  expect(await push.getState()).toEqual({ kind: 'on', isVerified: true })
})

test.each([
  ['the server deleted the row', []],
  ['the keys differ', [{ id: 'x', endpoint: 'https://web.push.apple.com/dead', p256dh: 'x', auth: 'x' }]],
])('replaces a possibly dead subscription: %s', async (_name, saved) => {
  const { push, rows, state, steps, createSubscription } = setup()
  state.subscription = createSubscription('dead', KEY)
  rows.push(...saved)
  expect(await push.getState()).toEqual({ kind: 'broken', reason: 'not-saved' })

  expect(await push.enable()).toBe('enabled')
  expect(steps.slice(-3)).toEqual(['unsubscribe', 'subscribe', 'db: upsert by endpoint'])
  expect(rows.map(({ endpoint }) => endpoint)).toEqual(['https://web.push.apple.com/new'])
  expect(await push.getState()).toEqual({ kind: 'on', isVerified: true })
})

test('keeps a saved subscription, and one that cannot be checked', async () => {
  const { push, state, steps } = setup()
  await push.enable()
  const { subscription } = state
  steps.length = 0

  expect(await push.enable()).toBe('enabled')
  state.dbError = true
  expect(await push.enable()).toBe('failed')
  expect(steps).not.toContain('unsubscribe')
  expect(state.subscription).toBe(subscription)
})

test('does not reuse a dead subscription that the browser refuses to remove', async () => {
  const { push, rows, state, createSubscription } = setup()
  state.subscription = createSubscription('dead', KEY)
  state.subscription.unsubscribe = () => Promise.reject(new Error('refused'))
  expect(await push.enable()).toBe('failed')
  expect(rows).toEqual([])
})

test('reports a failure when saving is not possible', async () => {
  const { push } = setup({ dbError: true })
  expect(await push.enable()).toBe('failed')
})

test('reads the result of the test function', async () => {
  const { push, client } = setup()
  const { invoke } = client.functions
  const summary = { total: 2, sent: 1, removed: 1, failures: { 410: 1, x: 'y' } }
  invoke.mockResolvedValueOnce({ data: summary, error: null })
  expect(await push.sendTest()).toEqual({ total: 2, sent: 1, failures: { 410: 1 } })
  expect(invoke).toHaveBeenCalledWith('send-test-push', { method: 'POST' })

  invoke.mockResolvedValueOnce({ data: null, error: new Error('offline') })
  expect(await push.sendTest()).toBeNull()
  invoke.mockResolvedValueOnce({ data: 'text', error: null })
  expect(await push.sendTest()).toBeNull()
})

test('lists all devices without their endpoints, and removes one by its id', async () => {
  const { push, rows, state, steps } = setup()
  await push.enable()
  const [own] = rows
  if (own) Object.assign(own, { created_at: '2026-12-24T05:00:00Z', last_success_at: null })
  rows.push({
    id: 'mac',
    endpoint: 'https://web.push.apple.com/mac',
    p256dh: 'p',
    auth: 'a',
    device_name: 'Mac',
    created_at: '2026-12-20T05:00:00Z',
    last_success_at: '2026-12-23T05:00:00Z',
  })
  const mac = {
    id: 'mac',
    name: 'Mac',
    createdAt: '2026-12-20T05:00:00Z',
    lastSuccessAt: '2026-12-23T05:00:00Z',
    isThisDevice: false,
  }
  const phone = {
    id: 'id-0',
    name: 'iPhone',
    createdAt: '2026-12-24T05:00:00Z',
    lastSuccessAt: null,
    isThisDevice: true,
  }
  expect(await push.listDevices()).toEqual([mac, phone])

  steps.length = 0
  expect(await push.removeDevice('mac')).toBe(true)
  expect(steps).toEqual(['db: delete'])
  expect(await push.listDevices()).toEqual([phone])

  state.dbError = true
  expect(await push.listDevices()).toBeNull()
  expect(await push.removeDevice('id-0')).toBe(false)
})

test('only an installed app of iOS with notifications can miss a tap', async () => {
  const { push, state, steps } = setup()
  expect(await push.hidesTaps()).toBe(false)
  await push.enable()
  steps.length = 0
  expect(await push.hidesTaps()).toBe(true)
  // Never with a filter, which would put the endpoint into the address.
  expect(steps).toEqual(['db: select'])

  state.permission = 'denied'
  expect(await push.hidesTaps()).toBe(false)
  state.permission = 'granted'
  Object.assign(navigator, { standalone: false })
  expect(await push.hidesTaps()).toBe(false)
  Object.assign(navigator, { standalone: true, userAgent: 'Macintosh', maxTouchPoints: 0 })
  expect(await push.hidesTaps()).toBe(false)
  Object.assign(navigator, { maxTouchPoints: 5 })
  expect(await push.hidesTaps()).toBe(true)
  await push.turnOff()
  expect(await push.hidesTaps()).toBe(false)
})

test('a device that was removed from another one misses no taps', async () => {
  const { push, rows, state } = setup()
  await push.enable()
  // Without an answer nothing speaks against it.
  state.dbError = true
  expect(await push.hidesTaps()).toBe(true)
  state.dbError = false
  rows.length = 0
  expect(await push.hidesTaps()).toBe(false)
  // It is still known when the server does not answer.
  state.dbError = true
  expect(await push.hidesTaps()).toBe(false)
  state.dbError = false
  await push.enable()
  expect(await push.hidesTaps()).toBe(true)
})

test('tells which notifications are on the screen, or nothing when that fails', async () => {
  const { push, shown } = setup()
  shown.push({ tag: 'a' }, { tag: 'b' })
  expect(await push.getShownTags()).toEqual(['a', 'b'])
  vi.stubGlobal('navigator', {})
  expect(await push.getShownTags()).toEqual([])
})
