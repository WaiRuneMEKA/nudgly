import { createSession, type Session } from '../features/auth/session'
import { createPushDevice, type PushDevice } from '../features/notifications/pushDevice'
import type { AppConfig } from '../lib/config'
import { createAppClient } from '../lib/supabase'

/** Everything that talks to Supabase. */
export interface Backend {
  session: Session
  push: PushDevice
}

export function createBackend(config: AppConfig): Backend {
  const client = createAppClient(config)
  return {
    session: createSession(client),
    push: createPushDevice(client, config.vapidPublicKey),
  }
}
