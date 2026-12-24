import { QueryClientProvider, useMutation, useQuery, type QueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createNotices, NoticesContext, useNotices } from '../lib/notices'
import type { AppClient } from '../lib/supabase'
import { CalendarDataContext } from './calendarData'
import { useCategories } from './categories'
import { AppClientContext, useAppClient } from './client'
import { SAVE_FAILED } from './errors'
import { setCompletedMutation, useItems, type Completion } from './items'
import { bootstrapMutation, settingsQuery } from './settings'
import { getVisibleItems } from './visibleItems'

function CalendarLoader({ children }: { children: ReactNode }) {
  const client = useAppClient()
  const notices = useNotices()
  const settings = useQuery(settingsQuery(client))
  const { categories, query: categoriesQuery } = useCategories(client)
  const { items, query: itemsQuery } = useItems(client)

  const bootstrap = useMutation(bootstrapMutation(client))
  const { mutate: startBootstrap } = bootstrap
  const hasStarted = useRef(false)
  const isNewUser = settings.data === null
  useEffect(() => {
    if (!isNewUser || hasStarted.current) return
    hasStarted.current = true
    startBootstrap()
  }, [isNewUser, startBootstrap])

  const completion = useMutation(setCompletedMutation(client))

  const visibleItems = useMemo(
    () => (items && categories ? getVisibleItems(items, categories) : null),
    [items, categories],
  )
  const queries = [settings, categoriesQuery, itemsQuery]
  const value = {
    items: visibleItems ?? [],
    isReady: visibleItems !== null,
    loadFailed: bootstrap.isError || queries.some((query) => query.isError && !query.isFetching),
    retryLoading: () => {
      if (bootstrap.isError) startBootstrap()
      for (const query of queries) if (query.isError) void query.refetch()
    },
    setCompleted: (occurrence: Completion) => {
      // The callbacks of mutate() would only report the last of several taps.
      completion.mutateAsync(occurrence).catch(() => {
        notices.show(SAVE_FAILED)
      })
    },
  }
  return <CalendarDataContext value={value}>{children}</CalendarDataContext>
}

interface Props {
  client: AppClient
  queryClient: QueryClient
  children: ReactNode
}

/**
 * Loads the calendar while someone is signed in, and gives the pages the clients for queries and
 * mutations of their own.
 */
export function CalendarDataProvider({ client, queryClient, children }: Props) {
  const [notices] = useState(createNotices)
  return (
    <QueryClientProvider client={queryClient}>
      <AppClientContext value={client}>
        <NoticesContext value={notices}>
          <CalendarLoader>{children}</CalendarLoader>
        </NoticesContext>
      </AppClientContext>
    </QueryClientProvider>
  )
}
