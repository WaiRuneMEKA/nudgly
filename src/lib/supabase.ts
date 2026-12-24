import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { AppConfig } from './config'
import type { Database } from './database.types'

export type AppClient = SupabaseClient<Database>

/** Where the client keeps the session in localStorage. */
export const SESSION_KEY = 'nudgly-session'

export function createAppClient({ supabaseUrl, supabaseKey }: AppConfig): AppClient {
  return createClient<Database>(supabaseUrl, supabaseKey, {
    auth: {
      storageKey: SESSION_KEY,
      // Login is by password only, so a token in the address must never start a session.
      detectSessionInUrl: false,
    },
  })
}
