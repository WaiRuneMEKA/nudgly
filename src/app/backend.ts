import type { QueryClient } from '@tanstack/react-query'
import { createQueryClient } from '../data/queryClient'
import { createSession, type Session } from '../features/auth/session'
import { createPushDevice, type PushDevice } from '../features/notifications/pushDevice'
import { forgetPreferencesAfter } from '../features/tasks/taskPreferences'
import type { AppConfig } from '../lib/config'
import { createAppClient, type AppClient } from '../lib/supabase'

/** Everything that talks to Supabase. */
export interface Backend {
  client: AppClient
  session: Session
  push: PushDevice
  queryClient: QueryClient
}

export function createBackend(config: AppConfig): Backend {
  const client = createAppClient(config)
  const session = createSession(client)
  forgetPreferencesAfter(session)
  return {
    client,
    session,
    push: createPushDevice(client, config.vapidPublicKey),
    queryClient: createQueryClient(session),
  }
}
