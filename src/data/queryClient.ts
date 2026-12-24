import { QueryClient } from '@tanstack/react-query'
import type { Session } from '../features/auth/session'

/** Holds what was read from the database until the session ends, for whatever reason it ends. */
export function createQueryClient(session: Session): QueryClient {
  const queryClient = new QueryClient()
  session.subscribe(() => {
    if (!session.isSignedIn()) queryClient.clear()
  })
  return queryClient
}
