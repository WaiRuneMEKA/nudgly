import { isInstalled, isIos } from '../../lib/device'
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

/** A device of the user that gets notifications. Its endpoint stays in this file. */
export interface RegisteredDevice {
  id: string
  /** Such as "iPhone", or empty */
  name: string
  createdAt: string
  lastSuccessAt: string | null
  isThisDevice: boolean
}

/** Push notifications of this device. */
export interface PushDevice {
  /** Never rejects and never asks for permission. */
  getState: () => Promise<PushState>
  /** Must be called directly in a tap handler, because it asks for permission. Never rejects. */
  enable: () => Promise<EnableResult>
  /**
   * Deletes the row of this device, then unsubscribes. Never rejects, and also works offline. Signing out
   * does it too, and does not count as a choice of the user.
   */
  turnOff: (reason?: 'sign-out') => Promise<void>
  /** Whether the user turned notifications off on this device on purpose. */
  wasTurnedOff: () => boolean
  /** Sends a notification to all devices of the user. Returns null when that is not possible. */
  sendTest: () => Promise<TestResult | null>
  /** All devices of the user, the oldest first, or null when they cannot be read. Never rejects. */
  listDevices: () => Promise<RegisteredDevice[] | null>
  /** Returns whether the device is gone. Never rejects. */
  removeDevice: (id: string) => Promise<boolean>
  /**
   * Whether a tap on a notification can bring the app back without telling it, which happens to an app
   * that is installed on iOS (WebKit bug 268797). A device that was removed from another one gets no
   * notifications. Asks the server about that, but does not wait long for it. Never rejects.
   */
  hidesTaps: () => Promise<boolean>
  /** The tags of the notifications that are still on the screen. Empty when unknown. Never rejects. */
  getShownTags: () => Promise<string[]>
}

/** Set while notifications are turned off, because the browser keeps the permission. */
const TURNED_OFF_KEY = 'nudgly-push-turned-off'
const ON_PURPOSE = '1'
const BY_SIGNING_OUT = 'sign-out'
const TIMEOUT_MS = 5000
/** Whoever returns to the app does not wait longer for an answer. */
const SHORT_TIMEOUT_MS = 1000

function toKeyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64Url.replaceAll('-', '+').replaceAll('_', '/')
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

const isTurnedOff = () => localStorage.getItem(TURNED_OFF_KEY) !== null
const wasTurnedOff = () => localStorage.getItem(TURNED_OFF_KEY) === ON_PURPOSE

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
  /** Whether this device had a row when the server was asked last. Until then, nothing speaks against it. */
  let hasRow = true
  /** Whether the last try to enable has failed. Then a missing answer does not mean that all is well. */
  let hasFailed = false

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
    const row = data.find(({ endpoint }) => endpoint === subscription.endpoint)
    hasRow = row !== undefined
    return row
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
    hasRow = true
  }

  return {
    async getState() {
      const isSupported =
        'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
      const permission = isSupported ? Notification.permission : 'default'
      const subscription =
        permission === 'granted' && !isTurnedOff()
          ? await getSubscription().catch(() => null)
          : null
      const isValid = subscription !== null && hasCurrentKey(subscription)
      const saved = isValid ? await isSaved(subscription) : 'no'
      if (saved === 'yes') hasFailed = false
      return getPushState({
        isSupported,
        isIos: isIos(),
        isInstalled: isInstalled(),
        permission,
        wasTurnedOff: isTurnedOff(),
        subscription: subscription ? (isValid ? 'valid' : 'other-key') : 'none',
        saved: saved === 'unknown' && hasFailed ? 'no' : saved,
      })
    },

    async enable() {
      try {
        // Nothing may be awaited before this line: iOS only shows the question right after a tap.
        const permission = await Notification.requestPermission()
        if (permission !== 'granted') return 'not-allowed'
        localStorage.removeItem(TURNED_OFF_KEY)
        await subscribe()
        hasFailed = false
        return 'enabled'
      } catch {
        hasFailed = true
        return 'failed'
      }
    },

    async turnOff(reason) {
      // Whoever turned them off before signing out still did it on purpose.
      const isOnPurpose = reason !== 'sign-out' || wasTurnedOff()
      localStorage.setItem(TURNED_OFF_KEY, isOnPurpose ? ON_PURPOSE : BY_SIGNING_OUT)
      try {
        const subscription = await getSubscription()
        if (subscription) await removeSubscription(subscription)
      } catch {
        // The browser refused. There is nothing left to try.
      }
    },

    wasTurnedOff,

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

    async listDevices() {
      try {
        const subscription = await getSubscription().catch(() => null)
        const { data, error } = await withTimeout(
          client
            .from('push_subscriptions')
            .select('id, endpoint, device_name, created_at, last_success_at'),
          TIMEOUT_MS,
        )
        if (error) return null
        return data
          .map((row) => ({
            id: row.id,
            name: row.device_name,
            createdAt: row.created_at,
            lastSuccessAt: row.last_success_at,
            isThisDevice: row.endpoint === subscription?.endpoint,
          }))
          .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      } catch {
        return null
      }
    },

    async removeDevice(id) {
      try {
        const { error } = await withTimeout(
          client.from('push_subscriptions').delete().eq('id', id),
          TIMEOUT_MS,
        )
        return !error
      } catch {
        return false
      }
    },

    async hidesTaps() {
      try {
        if (!isIos() || !isInstalled() || !('Notification' in window)) return false
        if (Notification.permission !== 'granted' || isTurnedOff()) return false
        const subscription = await withTimeout(getSubscription(), SHORT_TIMEOUT_MS)
        if (!subscription) return false
        await withTimeout(findRow(subscription), SHORT_TIMEOUT_MS).catch(() => undefined)
        return hasRow
      } catch {
        return false
      }
    },

    async getShownTags() {
      try {
        const registration = await withTimeout(
          navigator.serviceWorker.getRegistration(),
          SHORT_TIMEOUT_MS,
        )
        if (!registration) return []
        const shown = await withTimeout(registration.getNotifications(), SHORT_TIMEOUT_MS)
        return shown.map(({ tag }) => tag)
      } catch {
        return []
      }
    },
  }
}
