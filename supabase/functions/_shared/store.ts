import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.121.0'
import type { StoredSubscription, SubscriptionStore } from './push.ts'

const TABLE = 'push_subscriptions'

/** Reads what the client may see: a user's own rows, or every row for the admin client. */
export async function listSubscriptions(client: SupabaseClient): Promise<StoredSubscription[]> {
  const { data, error } = await client
    .from(TABLE)
    .select('id, endpoint, p256dh, auth')
    .overrideTypes<StoredSubscription[], { merge: false }>()
  if (error) throw new Error(`Reading subscriptions failed (${error.code})`)
  return data
}

/**
 * Needs the admin client. The push is already sent when these run, so a failure here is logged
 * and does not turn the whole request into an error.
 */
export function createStore(admin: SupabaseClient): SubscriptionStore {
  return {
    async remove(ids) {
      const { error } = await admin.from(TABLE).delete().in('id', ids)
      if (error) console.error(`Deleting expired subscriptions failed (${error.code})`)
    },
    async markSuccess(ids, at) {
      const { error } = await admin
        .from(TABLE)
        .update({ last_success_at: at.toISOString() })
        .in('id', ids)
      if (error) console.error(`Updating last_success_at failed (${error.code})`)
    },
  }
}
