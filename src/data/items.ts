import { mutationOptions, queryOptions, type MutationFunctionContext } from '@tanstack/react-query'
import type { Reminder } from '../../shared/alerts'
import type { OccurrenceState } from '../../shared/recurrence'
import type { Database } from '../lib/database.types'
import type { AppClient } from '../lib/supabase'
import { queryKeys } from './keys'
import { PAGE_SIZE, readAll, send } from './request'

type Row = Database['public']['Tables']['items']['Row']

export type Item = Omit<Row, 'kind'> & { kind: 'task' | 'event' }
/** Fits the functions in shared/, such as getOccurrences(item, item.states, days). */
export type ItemWithDetails = Item & { reminders: Reminder[]; states: OccurrenceState[] }

type Schedule = Pick<Item, 'all_day' | 'start_at' | 'end_at' | 'start_date' | 'end_date'>
/** What the user can edit. The kind follows from the category. */
type Fields = Schedule &
  Pick<
    Item,
    'category_id' | 'title' | 'notes' | 'location' | 'url' | 'course' | 'priority' | 'timezone' | 'rrule'
  > & { reminders: Pick<Reminder, keyof Reminder>[] }

/** An id made by the app keeps a repeated request from creating the item twice. */
export type NewItem = Pick<Fields, 'category_id' | 'title'> & Partial<Fields> & { id?: string }
/** Fields that are left out keep their value. */
export type ItemChange = Partial<Fields> & {
  id: string
  /** rev and updated_at of the item that the user started to edit. */
  expected_rev: number
  expected_updated_at: string
}

export type Scope = 'this_only' | 'all_future'

export interface OccurrenceEdit {
  itemId: string
  key: string
  scope: Scope
  expectedRev: number
  expectedUpdatedAt: string
  /** The schedule is the new one of this occurrence. */
  fields: Schedule & Partial<Fields>
}

function groupByItem<T extends { item_id: string }>(rows: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const group = groups.get(row.item_id)
    if (group) group.push(row)
    else groups.set(row.item_id, [row])
  }
  return groups
}

function readItems(client: AppClient, signal: AbortSignal) {
  return readAll<Item>((after) => {
    const query = client.from('items').select('*', { count: 'exact' }).is('deleted_at', null)
    return (after ? query.gt('id', after.id) : query)
      .order('id')
      .limit(PAGE_SIZE)
      .abortSignal(signal)
      .overrideTypes<Item[], { merge: false }>()
  })
}

function readReminders(client: AppClient, signal: AbortSignal) {
  return readAll<Reminder & { id: string; item_id: string }>((after) => {
    const query = client
      .from('reminders')
      .select('id, item_id, type, minutes_before, days_before, at_time, remind_at', {
        count: 'exact',
      })
    return (after ? query.gt('id', after.id) : query)
      .order('id')
      .limit(PAGE_SIZE)
      .abortSignal(signal)
      .overrideTypes<(Reminder & { id: string; item_id: string })[], { merge: false }>()
  })
}

function readStates(client: AppClient, signal: AbortSignal) {
  return readAll<OccurrenceState & { item_id: string }>((after) => {
    const query = client
      .from('occurrence_states')
      .select('item_id, occurrence_key, completed_at, is_cancelled', { count: 'exact' })
    return (
      after
        ? query.or(
            `item_id.gt.${after.item_id},` +
              `and(item_id.eq.${after.item_id},occurrence_key.gt.${after.occurrence_key})`,
          )
        : query
    )
      .order('item_id')
      .order('occurrence_key')
      .limit(PAGE_SIZE)
      .abortSignal(signal)
  })
}

/** Every item that is not in the trash. */
export function itemsQuery(client: AppClient) {
  return queryOptions({
    queryKey: queryKeys.items,
    async queryFn({ signal }): Promise<ItemWithDetails[]> {
      // The items must come first. When another device changes a reminder in between, the item then
      // has its old rev, and saving it is a conflict. The other way round, old reminders with the new
      // rev would silently overwrite the change.
      const items = await readItems(client, signal)
      const [reminders, states] = await Promise.all([
        readReminders(client, signal),
        readStates(client, signal),
      ])
      const remindersByItem = groupByItem(reminders)
      const statesByItem = groupByItem(states)
      return items.map((item) => ({
        ...item,
        reminders: remindersByItem.get(item.id) ?? [],
        states: statesByItem.get(item.id) ?? [],
      }))
    },
  })
}

/** Also after a failure, because a conflict means that the loaded items are old. */
const refresh = ({ client }: MutationFunctionContext) =>
  client.invalidateQueries({ queryKey: queryKeys.items })

/** The mutations below return the changed items, the one that was edited first. */
type ChangedItems = Item[]

/** Creates an item, or changes one without repeats. */
export function saveItemMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (payload: NewItem | ItemChange) =>
      send(
        client.rpc('save_item', { payload }).overrideTypes<ChangedItems, { merge: false }>(),
      ),
    onSettled: (_data, _error, _payload, _result, context) => refresh(context),
  })
}

/** Moves an item to the trash. To undo, pass deleted: false and the rev that this returned. */
export function setItemDeletedMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (item: { itemId: string; deleted: boolean; expectedRev: number }) =>
      send(
        client
          .rpc('set_item_deleted', {
            p_item_id: item.itemId,
            p_deleted: item.deleted,
            p_expected_rev: item.expectedRev,
          })
          .overrideTypes<ChangedItems, { merge: false }>(),
      ),
    onSettled: (_data, _error, _item, _result, context) => refresh(context),
  })
}

export function setCompletedMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (occurrence: { itemId: string; key: string; completed: boolean }) =>
      send(
        client
          .rpc('set_occurrence_completed', {
            p_item_id: occurrence.itemId,
            p_key: occurrence.key,
            p_completed: occurrence.completed,
          })
          .overrideTypes<ChangedItems, { merge: false }>(),
      ),
    onSettled: (_data, _error, _occurrence, _result, context) => refresh(context),
  })
}

export function editOccurrenceMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (edit: OccurrenceEdit) =>
      send(
        client
          .rpc('edit_occurrence', {
            p_item_id: edit.itemId,
            p_key: edit.key,
            p_scope: edit.scope,
            p_expected_rev: edit.expectedRev,
            p_expected_updated_at: edit.expectedUpdatedAt,
            payload: edit.fields,
          })
          .overrideTypes<ChangedItems, { merge: false }>(),
      ),
    onSettled: (_data, _error, _edit, _result, context) => refresh(context),
  })
}

/**
 * To undo this_only, see setItemDeletedMutation when the returned item is in the trash. To undo
 * all_future, save the item with the rrule that it had before.
 */
export function deleteOccurrenceMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (occurrence: { itemId: string; key: string; scope: Scope; expectedRev: number }) =>
      send(
        client
          .rpc('delete_occurrence', {
            p_item_id: occurrence.itemId,
            p_key: occurrence.key,
            p_scope: occurrence.scope,
            p_expected_rev: occurrence.expectedRev,
          })
          .overrideTypes<ChangedItems, { merge: false }>(),
      ),
    onSettled: (_data, _error, _occurrence, _result, context) => refresh(context),
  })
}
