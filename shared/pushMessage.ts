import { urlToAppPath } from './appPath'

export interface PushNotification {
  title: string
  body: string
  /** Where a tap leads, always a path inside the app. */
  url: string
  tag: string | undefined
}

const FALLBACK_TITLE = 'Nudgly'
const FALLBACK_BODY = 'Open the app to see what is new.'

function toObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? { ...value } : {}
}

/** The "notification" part of a declarative push message. */
function readNotification(text: string): Record<string, unknown> {
  try {
    return toObject(toObject(JSON.parse(text)).notification)
  } catch {
    return {}
  }
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/**
 * Turns the text of a declarative push message (supabase/functions/_shared/push.ts) into a
 * notification, for browsers that leave showing it to the service worker. It never fails, because
 * iOS takes the permission away from an app that receives a push without showing a notification.
 */
export function parsePushMessage(text: string, origin: string): PushNotification {
  const data = readNotification(text)
  const title = readText(data.title)
  return {
    title: title ?? FALLBACK_TITLE,
    body: readText(data.body) ?? (title ? '' : FALLBACK_BODY),
    url: urlToAppPath(data.navigate, origin) ?? '/',
    tag: readText(data.tag),
  }
}
