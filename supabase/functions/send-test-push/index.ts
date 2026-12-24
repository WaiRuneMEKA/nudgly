// Sends a test notification to every device of the signed-in user.
import { withSupabase } from 'npm:@supabase/server@1.10.0'
import { deliver, readVapidKeys } from '../_shared/push.ts'
import { createStore, listSubscriptions } from '../_shared/store.ts'

export default {
  fetch: withSupabase({ auth: 'user' }, async (request, ctx) => {
    if (request.method !== 'POST') {
      return Response.json({ error: 'method_not_allowed' }, { status: 405 })
    }
    try {
      const vapid = readVapidKeys((name) => Deno.env.get(name))
      // Row level security limits this client to the user's own rows.
      const subscriptions = await listSubscriptions(ctx.supabase)
      const summary = await deliver(
        subscriptions,
        {
          title: 'Nudgly',
          body: 'Test notification',
          // Not the start page, so that a tap proves that deep links work.
          url: '/tasks',
          tag: `test-${Date.now()}`,
        },
        createStore(ctx.supabaseAdmin),
        { vapid },
      )
      return Response.json(summary)
    } catch (error) {
      console.error('send-test-push failed:', error instanceof Error ? error.message : 'unknown')
      return Response.json({ error: 'internal_error' }, { status: 500 })
    }
  }),
}
