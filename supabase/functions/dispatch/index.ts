// Called every minute by cron. This is the trial version from Phase 2, which only proves that
// cron can reach a phone. Phase 8 replaces the body with the real dispatcher.
import { withSupabase } from 'npm:@supabase/server@1.10.0'
import { rejectDispatch } from '../_shared/dispatchAuth.ts'
import { deliver, readVapidKeys } from '../_shared/push.ts'
import { createStore, listSubscriptions } from '../_shared/store.ts'
import { formatBangkokTime } from '../_shared/time.ts'

export default {
  // The caller is the database, not a user or a browser, so the shared secret is the only check.
  fetch: withSupabase({ auth: 'none', cors: 'disabled' }, async (request, ctx) => {
    const rejection = await rejectDispatch(request, Deno.env.get('DISPATCH_SECRET'))
    if (rejection) return rejection
    if (request.method !== 'POST') {
      return Response.json({ error: 'method_not_allowed' }, { status: 405 })
    }
    try {
      const vapid = readVapidKeys((name) => Deno.env.get(name))
      const time = formatBangkokTime(new Date())
      const summary = await deliver(
        await listSubscriptions(ctx.supabaseAdmin),
        {
          title: 'Nudgly',
          body: `Scheduled test at ${time}`,
          url: '/tasks',
          tag: `scheduled-test-${time}`,
        },
        createStore(ctx.supabaseAdmin),
        // Late trial messages are useless, so the push service may drop them after 5 minutes.
        { vapid, ttlSeconds: 300 },
      )
      return Response.json(summary)
    } catch (error) {
      console.error('dispatch failed:', error instanceof Error ? error.message : 'unknown')
      return Response.json({ error: 'internal_error' }, { status: 500 })
    }
  }),
}
