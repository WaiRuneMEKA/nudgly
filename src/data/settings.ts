import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { Database } from '../lib/database.types'
import type { AppClient } from '../lib/supabase'
import { queryKeys } from './keys'
import { send } from './request'

export type Settings = Database['public']['Tables']['user_settings']['Row']
export type SettingsChange = Partial<Pick<Settings, 'timezone' | 'all_day_alert_time'>>

/** Null until bootstrapMutation has run for a new user. */
export function settingsQuery(client: AppClient) {
  return queryOptions({
    queryKey: queryKeys.settings,
    queryFn: ({ signal }): Promise<Settings | null> =>
      send(client.from('user_settings').select().abortSignal(signal).maybeSingle()),
  })
}

const DEFAULT_ALERT_TIME = '09:00'

/** For new alerts of all-day items, such as "09:00". */
export const getAllDayAlertTime = (settings: Settings | null | undefined) =>
  settings?.all_day_alert_time.slice(0, 5) ?? DEFAULT_ALERT_TIME

export function updateSettingsMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (change: SettingsChange) =>
      // The API refuses an update without a filter. Row level security picks the only row.
      send(client.from('user_settings').update(change).not('user_id', 'is', null)),
    async onSuccess(_data, change, _result, { client: queryClient }) {
      // An answer that is on its way can be from before the change.
      await queryClient.cancelQueries({ queryKey: queryKeys.settings })
      queryClient.setQueryData<Settings | null>(
        queryKeys.settings,
        (settings) => settings && { ...settings, ...change },
      )
    },
    onSettled: (_data, _error, _change, _result, context) => {
      void context.client.invalidateQueries({ queryKey: queryKeys.settings })
    },
  })
}

/** Creates the settings and the first categories of a new user. Safe to repeat. */
export function bootstrapMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: () => send(client.rpc('bootstrap_user')),
    onSettled: (_data, _error, _variables, _result, context) =>
      Promise.all([
        context.client.invalidateQueries({ queryKey: queryKeys.settings }),
        context.client.invalidateQueries({ queryKey: queryKeys.categories }),
      ]),
  })
}
