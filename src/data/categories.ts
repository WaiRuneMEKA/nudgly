import { mutationOptions, queryOptions, type MutationFunctionContext } from '@tanstack/react-query'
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

export function createCategoryMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (category: NewCategory) => send(client.from('categories').insert(category)),
    onSettled: (_data, _error, _category, _result, context) => refresh(context),
  })
}

export function updateCategoryMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: ({ id, ...change }: CategoryChange) =>
      send(client.from('categories').update(change).eq('id', id)),
    onSettled: (_data, _error, _change, _result, context) => refresh(context),
  })
}

/** Fails with code 23503 while the category has items, also ones in the trash. Archive it then. */
export function deleteCategoryMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (id: string) => send(client.from('categories').delete().eq('id', id)),
    onSettled: (_data, _error, _id, _result, context) => refresh(context),
  })
}
