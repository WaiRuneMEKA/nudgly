import type { QueryClient } from '@tanstack/react-query'
import { createQueryClient } from '../data/queryClient'
import { createSession, type Session } from '../features/auth/session'
import { createPushDevice, type PushDevice } from '../features/notifications/pushDevice'
import type { AppConfig } from '../lib/config'
import { createAppClient } from '../lib/supabase'

/** Everything that talks to Supabase. */
export interface Backend {
  session: Session
  push: PushDevice
  queryClient: QueryClient
}

export function createBackend(config: AppConfig): Backend {
  const client = createAppClient(config)
  const session = createSession(client)
  return {
    session,
    push: createPushDevice(client, config.vapidPublicKey),
    queryClient: createQueryClient(session),
  }
}
