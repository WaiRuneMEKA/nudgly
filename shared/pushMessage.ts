import { toAppPath } from './appPath'

export interface PushNotification {
  title: string
  body: string
  /** Where a tap leads, always a path inside the app. */
  url: string
  tag: string | undefined
}

const FALLBACK_TITLE = 'Nudgly'
const FALLBACK_BODY = 'Open the app to see what is new.'

function parseObject(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null ? { ...value } : {}
  } catch {
    return {}
  }
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

/**
 * Turns the text of a push message into a notification. It never fails, because iOS takes the
 * permission away from an app that receives a push without showing a notification.
 */
export function parsePushMessage(text: string, origin: string): PushNotification {
  const data = parseObject(text)
  const title = readText(data.title)
  return {
    title: title ?? FALLBACK_TITLE,
    body: readText(data.body) ?? (title ? '' : FALLBACK_BODY),
    url: toAppPath(data.url, origin) ?? '/',
    tag: readText(data.tag),
  }
}
