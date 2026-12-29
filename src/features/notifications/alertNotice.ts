import type { RegisteredDevice } from './pushDevice'
import type { PushState } from './pushState'

export interface NoticeFacts {
  state: PushState
  /** All devices of the user, or null when they could not be read */
  devices: readonly Pick<RegisteredDevice, 'isThisDevice'>[] | null
  /** A phone or a tablet, where the user expects alerts */
  isMobile: boolean
  /** The user turned notifications off on this device on purpose. */
  wasTurnedOff: boolean
}

type Kind = Exclude<PushState['kind'], 'on'>

/** For all: no device at all gets the alerts, and not only this one. */
export type AlertNotice =
  | { kind: Kind; isForAll: true }
  | { kind: Exclude<Kind, 'needs-install'>; isForAll: false }

/** Whether a form with alerts has to say that they will not arrive, or null. */
export function getAlertNotice(facts: NoticeFacts): AlertNotice | null {
  const { state, devices, isMobile, wasTurnedOff } = facts
  if (state.kind === 'on') return null
  // This device can still have a row, but nothing arrives here.
  if (devices?.every(({ isThisDevice }) => isThisDevice)) {
    return { kind: state.kind, isForAll: true }
  }
  // The installed app on the same iPhone can be one of the others, and gets them.
  if (state.kind === 'needs-install') return null
  // Alerts on the phone alone are fine for whoever works on a computer.
  return isMobile && !wasTurnedOff ? { kind: state.kind, isForAll: false } : null
}

const REASONS = {
  off: 'Notifications are off on this device',
  broken: 'Notifications are off on this device',
  blocked: 'Notifications are blocked on this device',
  'needs-install': 'Notifications only work in the installed app',
  unsupported: 'This browser does not support notifications',
} as const

const STEPS = 'The steps are in Settings → Notifications in Nudgly.'

/**
 * In parts, so that a screen reader says only the one that changes with another number of alerts, and not
 * all of it again.
 */
export function describeAlertNotice(
  { kind, isForAll }: AlertNotice,
  alertCount: number,
): readonly string[] {
  const alerts = alertCount === 1 ? 'this alert' : 'these alerts'
  const parts = isForAll
    ? [`${REASONS[kind]}, and no other device will get `, alerts, '.']
    : [`${REASONS[kind]}, so `, alerts, ' will not arrive here.']
  if (kind === 'blocked' || kind === 'needs-install') return [...parts, ` ${STEPS}`]
  if (kind === 'unsupported' && isForAll) {
    return [...parts, ' Turn them on in Nudgly on another device.']
  }
  return parts
}

/** Whether a button can help. The other kinds need steps outside of the app. */
export const canEnable = ({ kind }: AlertNotice) => kind === 'off' || kind === 'broken'
