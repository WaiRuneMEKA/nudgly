import { MutationCache, QueryClient } from '@tanstack/react-query'
import type { Session } from '../features/auth/session'
import { DataError } from './errors'
import { forgetLostDeletions } from './items'
import { forgetFailedSaves } from './occurrences'
import { forgetLostSaves, rememberLostSave } from './pendingSaves'
import { forgetReplacements } from './replacedOccurrences'

const MAX_RETRIES = 1

/** Holds what was read from the database until the session ends, for whatever reason it ends. */
export function createQueryClient(session: Session): QueryClient {
  const queryClient = new QueryClient({
    mutationCache: new MutationCache({
      onError: (error, variables, _result, { options }) => {
        rememberLostSave(error, options.mutationKey, variables)
      },
    }),
    defaultOptions: {
      queries: {
        // By default, requests wait without an end while the device is offline. They must fail instead,
        // so that the app can say so. Coming back online loads again.
        networkMode: 'always',
        refetchOnReconnect: true,
        // CalendarDataProvider loads everything and stays mounted, so opening a page loads nothing again.
        // Returning to the app does.
        refetchOnMount: false,
        // Only when there was no answer. An error of the database would come again.
        retry: (failures, error) =>
          failures < MAX_RETRIES &&
          navigator.onLine &&
          error instanceof DataError &&
          error.code === '',
      },
      mutations: { networkMode: 'always' },
    },
  })
  session.subscribe(() => {
    if (session.isSignedIn()) return
    queryClient.clear()
    forgetReplacements()
    forgetLostSaves()
    forgetFailedSaves()
    forgetLostDeletions()
  })
  return queryClient
}
