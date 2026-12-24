import {
  mutationOptions,
  queryOptions,
  useMutationState,
  useQuery,
  type MutationFunctionContext,
} from '@tanstack/react-query'
import { useMemo } from 'react'
import type { Database } from '../lib/database.types'
import type { AppClient } from '../lib/supabase'
import { queryKeys } from './keys'
import { PAGE_SIZE, readAll, send } from './request'

type Row = Database['public']['Tables']['categories']['Row']

export type Category = Omit<Row, 'kind'> & { kind: 'task' | 'event' }

type Fields = Pick<
  Category,
  'name' | 'color' | 'kind' | 'default_minutes_before' | 'sort_order' | 'is_visible' | 'archived_at'
>
export type NewCategory = Pick<Fields, 'name' | 'color' | 'kind'> & Partial<Fields>
/** The kind can only change while the category has no items. */
export type CategoryChange = Pick<Category, 'id'> & Partial<Fields>

/** Includes archived categories, because old items still belong to them. */
export function categoriesQuery(client: AppClient) {
  return queryOptions({
    queryKey: queryKeys.categories,
    async queryFn({ signal }) {
      const categories = await readAll<Category>((after) => {
        const query = client.from('categories').select('*', { count: 'exact' })
        return (after ? query.gt('id', after.id) : query)
          .order('id')
          .limit(PAGE_SIZE)
          .abortSignal(signal)
          .overrideTypes<Category[], { merge: false }>()
      })
      return categories.sort((a, b) => a.sort_order - b.sort_order)
    },
  })
}

const refresh = ({ client }: MutationFunctionContext) =>
  client.invalidateQueries({ queryKey: queryKeys.categories })

/** Puts a finished change into the cache, so that the screen does not wait for the reading. */
async function store(
  { client }: MutationFunctionContext,
  change: (categories: Category[]) => Category[],
) {
  // An answer that is on its way can be from before the change.
  await client.cancelQueries({ queryKey: queryKeys.categories })
  client.setQueryData<Category[]>(queryKeys.categories, (categories) =>
    categories && change(categories).sort((a, b) => a.sort_order - b.sort_order),
  )
}

export function createCategoryMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (category: NewCategory) =>
      send(
        client
          .from('categories')
          .insert(category)
          .select()
          .overrideTypes<Category[], { merge: false }>(),
      ),
    onSuccess: (created, _category, _result, context) =>
      store(context, (categories) => [...categories, ...created]),
    onSettled: (_data, _error, _category, _result, context) => {
      // Not awaited, here and below: the change is done, however long the reading takes.
      void refresh(context)
    },
  })
}

export function updateCategoryMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: ({ id, ...change }: CategoryChange) =>
      send(client.from('categories').update(change).eq('id', id)),
    onSuccess: (_data, change, _result, context) =>
      store(context, (categories) =>
        categories.map((category) =>
          category.id === change.id ? { ...category, ...change } : category,
        ),
      ),
    onSettled: (_data, _error, _change, _result, context) => {
      void refresh(context)
    },
  })
}

/** Fails with code 23503 while the category has items, also ones in the trash. Archive it then. */
export function deleteCategoryMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (id: string) => send(client.from('categories').delete().eq('id', id)),
    onSuccess: (_data, id, _result, context) =>
      store(context, (categories) => categories.filter((category) => category.id !== id)),
    onSettled: (_data, _error, _id, _result, context) => {
      void refresh(context)
    },
  })
}

interface VisibilityChange {
  ids: string[]
  isVisible: boolean
}

const VISIBILITY_KEY = ['set-categories-visible']

const applyVisibility = (categories: Category[], { ids, isVisible }: VisibilityChange) =>
  categories.map((category) =>
    ids.includes(category.id) ? { ...category, is_visible: isVisible } : category,
  )

/**
 * Shows or hides calendars. useCategories() shows it at once, and no longer when it fails. The cache
 * holds what the server has.
 */
export function setCategoriesVisibleMutation(client: AppClient) {
  return mutationOptions({
    mutationKey: VISIBILITY_KEY,
    // One after the other, so that the last tap wins.
    scope: { id: 'set-categories-visible' },
    mutationFn: ({ ids, isVisible }: VisibilityChange) =>
      send(client.from('categories').update({ is_visible: isVisible }).in('id', ids)),
    onSuccess: (_data, change, _result, context) =>
      store(context, (categories) => applyVisibility(categories, change)),
    // Only the last of several taps loads the calendars again.
    onSettled: (_data, _error, _change, _result, context) => {
      if (context.client.isMutating({ mutationKey: VISIBILITY_KEY }) === 1) void refresh(context)
    },
  })
}

/** The calendars with the taps on their way. */
export function useCategories(client: AppClient) {
  const query = useQuery(categoriesQuery(client))
  const taps = useMutationState({
    filters: { mutationKey: VISIBILITY_KEY, status: 'pending' },
    select: ({ state }) => state.variables as VisibilityChange,
  })
  const { data } = query
  const categories = useMemo(() => data && taps.reduce(applyVisibility, data), [data, taps])
  return { query, categories }
}
