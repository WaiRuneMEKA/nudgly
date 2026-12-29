import type { PushDevice } from '../notifications/pushDevice'
import type { Session } from './session'

/**
 * The order matters: deleting the row of this device needs the session, so it comes first. The
 * steps before the last one never reject and are limited in time, so signing out always works.
 */
export async function signOut(push: PushDevice, session: Session): Promise<void> {
  await push.turnOff('sign-out')
  await session.end()
}
