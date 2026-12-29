import { QueryClientProvider, useMutation, useQuery, type QueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createNotices, NoticesContext, useNotices } from '../lib/notices'
import type { AppClient } from '../lib/supabase'
import { CalendarDataContext } from './calendarData'
import { setCategoriesVisibleMutation, useCategories } from './categories'
import { AppClientContext, useAppClient } from './client'
import { NotFoundError, SAVE_FAILED } from './errors'
import { useMovedItems, useMoveGuard, useMoveItem, useMoveOccurrence } from './itemMoves'
import { setCompletedMutation, useItems, type Completion } from './items'
import { countReplacements } from './replacedOccurrences'
import { bootstrapMutation, settingsQuery } from './settings'
import { getAllItems, getVisibleItems } from './visibleItems'

function CalendarLoader({ children }: { children: ReactNode }) {
  const client = useAppClient()
  const notices = useNotices()
  const settings = useQuery(settingsQuery(client))
  const { categories, query: categoriesQuery } = useCategories(client)
  const { items: savedItems, query: itemsQuery } = useItems(client)
  const items = useMovedItems(savedItems)
  useMoveGuard()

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
  const visibility = useMutation(setCategoriesVisibleMutation(client))
  const moveItem = useMoveItem(client, settings.data)
  const moveOccurrence = useMoveOccurrence(client, settings.data)

  const visibleItems = useMemo(
    () => (items && categories ? getVisibleItems(items, categories) : null),
    [items, categories],
  )
  const allItems = useMemo(
    () => (items && categories ? getAllItems(items, categories) : null),
    [items, categories],
  )
  const queries = [settings, categoriesQuery, itemsQuery]
  const setCompleted = (tap: Omit<Completion, 'since'>, since = countReplacements()) => {
    // The callbacks of mutate() would only report the last of several taps.
    completion.mutateAsync({ ...tap, since }).catch((error: unknown) => {
      // The time from before is nowhere else any more.
      const canRetry = tap.completedAt !== undefined && !(error instanceof NotFoundError)
      const retry = () => {
        setCompleted(tap, since)
      }
      notices.show(
        canRetry ? { ...SAVE_FAILED, action: { label: 'Retry', onPress: retry } } : SAVE_FAILED,
      )
    })
  }
  const value = {
    items: visibleItems ?? [],
    allItems: allItems ?? [],
    categories: categories ?? [],
    isReady: visibleItems !== null,
    loadFailed: bootstrap.isError || queries.some((query) => query.isError && !query.isFetching),
    retryLoading: () => {
      if (bootstrap.isError) startBootstrap()
      for (const query of queries) if (query.isError) void query.refetch()
    },
    setCompleted,
    setCategoryVisible: (id: string, isVisible: boolean) => {
      visibility.mutateAsync({ ids: [id], isVisible }).catch(() => {
        notices.show(SAVE_FAILED)
      })
    },
    moveItem,
    moveOccurrence,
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
