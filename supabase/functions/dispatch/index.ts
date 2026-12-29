// Called every minute by cron when there is something to do, see private.invoke_dispatch_if_needed.
import { withSupabase } from 'npm:@supabase/server@1.10.0'
import { rejectDispatch } from '../_shared/dispatchAuth.ts'
import { dispatch, TTL_SECONDS } from '../_shared/dispatcher.ts'
import { readVapidKeys, sendPush } from '../_shared/push.ts'

export default {
  // The caller is the database, not a user or a browser, so the shared secret is the only check.
  fetch: withSupabase({ auth: 'none', cors: 'disabled' }, async (request, ctx) => {
    const rejection = await rejectDispatch(request, Deno.env.get('DISPATCH_SECRET'))
    if (rejection) return rejection
    if (request.method !== 'POST') {
      return Response.json({ error: 'method_not_allowed' }, { status: 405 })
    }
    try {
      // Before anything is claimed, because without the keys every attempt would be lost.
      const vapid = readVapidKeys((name) => Deno.env.get(name))
      const summary = await dispatch({
        client: ctx.supabaseAdmin,
        send: (subscriptions, message) =>
          sendPush(subscriptions, message, { vapid, ttlSeconds: TTL_SECONDS }),
      })
      return Response.json(summary)
    } catch (error) {
      console.error('dispatch failed:', error instanceof Error ? error.message : 'unknown')
      return Response.json({ error: 'internal_error' }, { status: 500 })
    }
  }),
}
