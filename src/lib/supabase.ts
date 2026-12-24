import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { AppConfig } from './config'

type PushSubscriptionInsert = Record<'endpoint' | 'p256dh' | 'auth' | 'device_name', string>
type PushSubscriptionRow = PushSubscriptionInsert &
  Record<'id' | 'user_id' | 'created_at', string> &
  Record<'last_success_at', string | null>

/** Only what the app uses so far. Must match supabase/migrations. */
export interface Database {
  public: {
    Tables: {
      push_subscriptions: {
        Row: PushSubscriptionRow
        Insert: PushSubscriptionInsert
        Update: Partial<PushSubscriptionInsert>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
  }
}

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
