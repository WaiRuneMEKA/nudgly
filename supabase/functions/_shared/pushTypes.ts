// What push.ts takes and answers. Without its packages, so that Node.js can load it for tests/db.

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

export const isSuccess = (status: PushStatus): boolean =>
  typeof status === 'number' && status >= 200 && status < 300

/** The subscription no longer exists at the push service. */
export const isGone = (status: PushStatus): boolean => status === 404 || status === 410

/** Whether the same message can arrive later. */
export const isTemporary = (status: PushStatus): boolean =>
  typeof status === 'number'
    ? status === 429 || status >= 500
    : status === 'timeout' || status === 'network_error'
