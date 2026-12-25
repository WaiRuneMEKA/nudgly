import { useQuery } from '@tanstack/react-query'
import { useCategories, type Category } from './categories'
import { useAppClient } from './client'
import { useItems, type ItemWithDetails } from './items'
import { getAllDayAlertTime, settingsQuery } from './settings'

/** All items and calendars, also those that the calendar leaves out. */
export interface CalendarSource {
  /** Undefined until loaded */
  items: ItemWithDetails[] | undefined
  categories: Category[] | undefined
  /** For new alerts of all-day items, such as "09:00" */
  allDayAlertTime: string | undefined
  isLoading: boolean
  retry: () => void
}

export function useCalendarSource(): CalendarSource {
  const client = useAppClient()
  const { items, query: itemsQuery } = useItems(client)
  const { categories, query: categoriesQuery } = useCategories(client)
  const settings = useQuery(settingsQuery(client))
  const queries = [itemsQuery, categoriesQuery, settings]
  return {
    items,
    categories,
    allDayAlertTime: settings.data === undefined ? undefined : getAllDayAlertTime(settings.data),
    isLoading: queries.some(({ isFetching }) => isFetching),
    retry() {
      for (const query of queries) if (query.isError) void query.refetch()
    },
  }
}
