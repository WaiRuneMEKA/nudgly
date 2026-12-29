import type { EnableResult } from './pushDevice'

/** What the user reads after a try to turn notifications on */
export const ENABLE_MESSAGES: Record<EnableResult, string> = {
  enabled: 'Notifications are on.',
  'not-allowed': 'Notifications were not allowed.',
  failed: 'Notifications could not be turned on. Check your connection and try again.',
}
