import type { AppClient } from '../../lib/supabase'
import { withTimeout } from '../../lib/withTimeout'
import { getPushState, type PushState } from './pushState'

export type EnableResult = 'enabled' | 'not-allowed' | 'failed'

export interface TestResult {
  sent: number
  total: number
  /** Number of failures for each status of the push service. */
  failures: Record<string, number>
}

/** Push notifications of this device. */
export interface PushDevice {
  /** Never rejects and never asks for permission. */
  getState: () => Promise<PushState>
  /** Must be called directly in a tap handler, because it asks for permission. Never rejects. */
  enable: () => Promise<EnableResult>
  /** Deletes the row of this device, then unsubscribes. Never rejects, and also works offline. */
  turnOff: () => Promise<void>
  /** Sends a notification to all devices of the user. Returns null when that is not possible. */
  sendTest: () => Promise<TestResult | null>
}

/** Set while notifications are turned off on purpose, because the browser keeps the permission. */
const TURNED_OFF_KEY = 'nudgly-push-turned-off'
const TIMEOUT_MS = 5000

function toKeyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64Url.replaceAll('-', '+').replaceAll('_', '/')
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

function isIos() {
  // An iPad says it is a Mac, but no Mac has a touch screen.
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  )
}

function isInstalled() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in navigator && navigator.standalone === true)
  )
}

function getDeviceName() {
  const names = ['iPhone', 'iPad', 'Android', 'Macintosh', 'Windows', 'Linux']
  const name = names.find((candidate) => navigator.userAgent.includes(candidate))
  if (name === 'Macintosh') return isIos() ? 'iPad' : 'Mac'
  return name ?? ''
}

function readFailures(value: unknown): Record<string, number> {
  if (typeof value !== 'object' || value === null) return {}
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === 'number'),
  )
}

export function createPushDevice(client: AppClient, vapidPublicKey: string): PushDevice {
  const applicationServerKey = toKeyBytes(vapidPublicKey)

  async function getSubscription() {
    if (!('serviceWorker' in navigator)) return null
    const registration = await navigator.serviceWorker.getRegistration()
    // Missing in Safari on iPhone outside an installed app, although the types say otherwise.
    if (!registration || !('pushManager' in registration)) return null
    return registration.pushManager.getSubscription()
  }

  function hasCurrentKey(subscription: PushSubscription) {
    const key = subscription.options.applicationServerKey
    // Some browsers do not tell. Then nothing speaks against the subscription.
    if (!key) return true
    const bytes = new Uint8Array(key)
    return (
      bytes.length === applicationServerKey.length &&
      bytes.every((byte, index) => byte === applicationServerKey[index])
    )
  }

  /**
   * Finds the row by comparing here. A filter would put the endpoint into the request URL, and
   * from there into the server logs.
   */
  async function findRow(subscription: PushSubscription) {
    const { data, error } = await withTimeout(
      client.from('push_subscriptions').select('id, endpoint, p256dh, auth'),
      TIMEOUT_MS,
    )
    if (error) throw new Error('Reading the subscriptions failed')
    return data.find((row) => row.endpoint === subscription.endpoint)
  }

  async function isSaved(subscription: PushSubscription) {
    try {
      const row = await findRow(subscription)
      const keys = subscription.toJSON().keys
      return row && row.p256dh === keys?.p256dh && row.auth === keys.auth ? 'yes' : 'no'
    } catch {
      return 'unknown'
    }
  }

  /** Offline the row stays. The push service then reports it as gone and the server deletes it. */
  async function deleteRow(subscription: PushSubscription) {
    if (!navigator.onLine) return
    try {
      const row = await findRow(subscription)
      if (!row) return
      await withTimeout(client.from('push_subscriptions').delete().eq('id', row.id), TIMEOUT_MS)
    } catch {
      // Same as offline.
    }
  }

  async function removeSubscription(subscription: PushSubscription) {
    await deleteRow(subscription)
    await withTimeout(subscription.unsubscribe(), TIMEOUT_MS)
  }

  /**
   * A browser refuses a second subscription with a different key. A subscription without a row may
   * be dead: the server deletes the row when the push service reports it as gone, and the browser
   * does not notice. When the database cannot be read, nothing is known, so it stays.
   */
  async function isUsable(subscription: PushSubscription) {
    return hasCurrentKey(subscription) && (await isSaved(subscription)) !== 'no'
  }

  async function subscribe() {
    const existing = await getSubscription()
    // Subscribing while the old one exists would only return the old one again.
    if (existing && !(await isUsable(existing))) await removeSubscription(existing)

    const registration = await withTimeout(navigator.serviceWorker.ready, 2 * TIMEOUT_MS)
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    })
    const { endpoint, keys } = subscription.toJSON()
    if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('Incomplete subscription')
    const { error } = await withTimeout(
      client
        .from('push_subscriptions')
        .upsert(
          { endpoint, p256dh: keys.p256dh, auth: keys.auth, device_name: getDeviceName() },
          { onConflict: 'endpoint' },
        ),
      TIMEOUT_MS,
    )
    if (error) throw new Error('Saving the subscription failed')
  }

  return {
    async getState() {
      const isSupported =
        'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
      const permission = isSupported ? Notification.permission : 'default'
      const wasTurnedOff = localStorage.getItem(TURNED_OFF_KEY) !== null
      const subscription =
        permission === 'granted' && !wasTurnedOff
          ? await getSubscription().catch(() => null)
          : null
      const isValid = subscription !== null && hasCurrentKey(subscription)
      return getPushState({
        isSupported,
        isIos: isIos(),
        isInstalled: isInstalled(),
        permission,
        wasTurnedOff,
        subscription: subscription ? (isValid ? 'valid' : 'other-key') : 'none',
        saved: isValid ? await isSaved(subscription) : 'no',
      })
    },

    async enable() {
      try {
        // Nothing may be awaited before this line: iOS only shows the question right after a tap.
        const permission = await Notification.requestPermission()
        if (permission !== 'granted') return 'not-allowed'
        localStorage.removeItem(TURNED_OFF_KEY)
        await subscribe()
        return 'enabled'
      } catch {
        return 'failed'
      }
    },

    async turnOff() {
      localStorage.setItem(TURNED_OFF_KEY, '1')
      try {
        const subscription = await getSubscription()
        if (subscription) await removeSubscription(subscription)
      } catch {
        // The browser refused. There is nothing left to try.
      }
    },

    async sendTest() {
      try {
        // Without an answer "data" is null.
        const { data } = await client.functions.invoke<unknown>('send-test-push', {
          method: 'POST',
        })
        if (typeof data !== 'object' || data === null) return null
        const { sent, total, failures } = data as Record<string, unknown>
        if (typeof sent !== 'number' || typeof total !== 'number') return null
        return { sent, total, failures: readFailures(failures) }
      } catch {
        return null
      }
    },
  }
}
