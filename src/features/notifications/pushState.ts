/** What the Notifications section shows. */
export type PushState =
  | { kind: 'unsupported' }
  /** iPhone or iPad, but opened in the browser instead of from the Home Screen. */
  | { kind: 'needs-install' }
  | { kind: 'blocked' }
  | { kind: 'off' }
  /** Turned on once, but messages would not arrive. */
  | { kind: 'broken'; reason: 'no-subscription' | 'not-saved' | 'key-changed' }
  /** "isVerified" is false when the database could not be asked, for example offline. */
  | { kind: 'on'; isVerified: boolean }

export interface PushFacts {
  isSupported: boolean
  isIos: boolean
  isInstalled: boolean
  permission: NotificationPermission
  /** Notifications were turned off on this device, also by signing out. The browser keeps the permission. */
  wasTurnedOff: boolean
  /** The subscription in the browser. */
  subscription: 'none' | 'valid' | 'other-key'
  /** Whether the database has the same subscription. */
  saved: 'yes' | 'no' | 'unknown'
}

export function getPushState(facts: PushFacts): PushState {
  // First, because Safari on iPhone has no push support at all outside an installed app.
  if (facts.isIos && !facts.isInstalled) return { kind: 'needs-install' }
  if (!facts.isSupported) return { kind: 'unsupported' }
  if (facts.permission === 'denied') return { kind: 'blocked' }
  if (facts.permission === 'default' || facts.wasTurnedOff) return { kind: 'off' }
  if (facts.subscription === 'none') return { kind: 'broken', reason: 'no-subscription' }
  if (facts.subscription === 'other-key') return { kind: 'broken', reason: 'key-changed' }
  if (facts.saved === 'no') return { kind: 'broken', reason: 'not-saved' }
  return { kind: 'on', isVerified: facts.saved === 'yes' }
}
