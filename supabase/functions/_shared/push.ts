// Sends Web Push messages. Endpoints, keys and message text must never reach the logs.
import { buildPushPayload } from 'npm:@block65/webcrypto-web-push@2.0.0'

export interface StoredSubscription {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

/** The encrypted message can hold about 3.9 KB. */
export interface PushMessage {
  title: string
  body: string
  /** A path inside the app, for example "/tasks". */
  url: string
  /** A notification replaces an earlier one with the same tag. */
  tag: string
}

/** Where the app is served. Links in notifications never leave it. */
const APP_ORIGIN = 'https://nudgly.vercel.app'

function toAppUrl(path: string): string {
  const url = path.startsWith('/') ? URL.parse(path, APP_ORIGIN) : null
  if (url?.origin !== APP_ORIGIN || url.pathname.startsWith('//')) {
    throw new Error('A notification must open a path inside the app')
  }
  return url.href
}

/**
 * A Declarative Web Push message. iOS 18.4 and later shows it and opens the URL without the service
 * worker. The URL must be absolute, because the system reads it without knowing the app's address.
 * Other browsers pass the same text to src/sw.ts, which reads it with shared/pushMessage.ts.
 */
export function toDeclarativeMessage({ title, body, url, tag }: PushMessage): string {
  return JSON.stringify({
    web_push: 8030,
    notification: { title, body, navigate: toAppUrl(url), tag },
  })
}

export interface VapidKeys {
  subject: string
  publicKey: string
  privateKey: string
}

/** The HTTP status from the push service, or why there is none. */
export type PushStatus =
  | number
  | 'blocked_endpoint'
  | 'encryption_failed'
  | 'timeout'
  | 'network_error'

export interface PushResult {
  id: string
  status: PushStatus
}

export interface PushSummary {
  total: number
  sent: number
  /** Subscriptions that no longer exist at the push service and were deleted. */
  removed: number
  /** Number of failures for each status. */
  failures: Record<string, number>
}

export interface SubscriptionStore {
  remove: (ids: string[]) => Promise<void>
  markSuccess: (ids: string[], at: Date) => Promise<void>
}

const PUSH_HOSTS = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com'])
const PUSH_HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com']

/** Users store these URLs, so only known push services are allowed as a destination. */
export function isAllowedEndpoint(endpoint: string): boolean {
  const url = URL.parse(endpoint)
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return false
  return (
    PUSH_HOSTS.has(url.hostname) ||
    PUSH_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix))
  )
}

export function readVapidKeys(getEnv: (name: string) => string | undefined): VapidKeys {
  const read = (name: string) => {
    const value = getEnv(name)?.trim()
    if (!value) throw new Error(`${name} is not set`)
    return value
  }
  const subject = read('VAPID_SUBJECT')
  // Apple answers 403 BadJwtToken to any other kind of subject.
  if (!/^(https:\/\/|mailto:)[^\s]+$/.test(subject)) {
    throw new Error('VAPID_SUBJECT must be an https: URL or a mailto: address')
  }
  const readKey = (name: string, length: number) => {
    const value = read(name)
    if (value.length !== length || !/^[A-Za-z0-9_-]+$/.test(value)) {
      throw new Error(`${name} is not a valid key`)
    }
    return value
  }
  // Unpadded base64url of 65 and 32 bytes.
  return {
    subject,
    publicKey: readKey('VAPID_PUBLIC_KEY', 87),
    privateKey: readKey('VAPID_PRIVATE_KEY', 43),
  }
}

export interface SendOptions {
  vapid: VapidKeys
  /** How long the push service keeps trying to reach a device that is offline. */
  ttlSeconds?: number
  timeoutMs?: number
  fetch?: typeof fetch
}

async function sendOne(
  subscription: StoredSubscription,
  data: string,
  { vapid, ttlSeconds = 3600, timeoutMs = 10_000, fetch: send = fetch }: SendOptions,
): Promise<PushStatus> {
  const { endpoint, p256dh, auth } = subscription
  if (!isAllowedEndpoint(endpoint)) return 'blocked_endpoint'

  let request: Awaited<ReturnType<typeof buildPushPayload>>
  try {
    request = await buildPushPayload(
      { data, options: { ttl: ttlSeconds, urgency: 'high' } },
      { endpoint, expirationTime: null, keys: { p256dh, auth } },
      vapid,
    )
  } catch {
    return 'encryption_failed'
  }

  try {
    const response = await send(endpoint, {
      method: 'POST',
      // Replaces the content type of the library, which writes its header names in lower case too.
      headers: { ...request.headers, 'content-type': 'application/notification+json' },
      body: request.body,
      // A redirect could lead to a host that is not on the list.
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
    await response.body?.cancel()
    return response.status
  } catch (error) {
    return error instanceof DOMException && error.name === 'TimeoutError'
      ? 'timeout'
      : 'network_error'
  }
}

/** Rejects before anything is sent when the message has a path outside the app. */
export async function sendPush(
  subscriptions: StoredSubscription[],
  message: PushMessage,
  options: SendOptions,
): Promise<PushResult[]> {
  const data = toDeclarativeMessage(message)
  return await Promise.all(
    subscriptions.map(async (subscription) => ({
      id: subscription.id,
      status: await sendOne(subscription, data, options),
    })),
  )
}

const isSuccess = (status: PushStatus) =>
  typeof status === 'number' && status >= 200 && status < 300
const isGone = (status: PushStatus) => status === 404 || status === 410

/** Sends the message, then records which devices got it and deletes the ones that are gone. */
export async function deliver(
  subscriptions: StoredSubscription[],
  message: PushMessage,
  store: SubscriptionStore,
  options: SendOptions,
): Promise<PushSummary> {
  const results = await sendPush(subscriptions, message, options)
  const idsWhere = (test: (status: PushStatus) => boolean) =>
    results.filter(({ status }) => test(status)).map(({ id }) => id)
  const sent = idsWhere(isSuccess)
  const gone = idsWhere(isGone)

  if (sent.length > 0) await store.markSuccess(sent, new Date())
  if (gone.length > 0) await store.remove(gone)

  const failures: Record<string, number> = {}
  for (const { status } of results) {
    if (!isSuccess(status)) failures[status] = (failures[status] ?? 0) + 1
  }
  return { total: results.length, sent: sent.length, removed: gone.length, failures }
}
