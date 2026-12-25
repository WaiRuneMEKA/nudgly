import {
  mutationOptions,
  queryOptions,
  useMutationState,
  useQuery,
  type MutationFunctionContext,
  type QueryClient,
} from '@tanstack/react-query'
import { useMemo } from 'react'
import { getAlertKey } from '../../shared/alertChoices'
import type { Reminder } from '../../shared/alerts'
import type { OccurrenceState } from '../../shared/recurrence'
import type { Database } from '../lib/database.types'
import type { AppClient } from '../lib/supabase'
import { ConflictError, DataError, NotFoundError } from './errors'
import { queryKeys } from './keys'
import { PAGE_SIZE, readAll, send } from './request'

type Row = Database['public']['Tables']['items']['Row']

export type Item = Omit<Row, 'kind'> & { kind: 'task' | 'event' }
/** Fits the functions in shared/, such as getOccurrences(item, item.states, days). */
export type ItemWithDetails = Item & { reminders: Reminder[]; states: OccurrenceState[] }

type Schedule = Pick<Item, 'all_day' | 'start_at' | 'end_at' | 'start_date' | 'end_date'>
/** What the user can edit. The kind follows from the category. */
export type Fields = Schedule &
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

/** All rows, or only those of one item. */
function readItems(client: AppClient, signal: AbortSignal, itemId?: string, withTrash = false) {
  return readAll<Item>((after) => {
    let query = client.from('items').select('*', { count: 'exact' })
    if (!withTrash) query = query.is('deleted_at', null)
    if (itemId !== undefined) query = query.eq('id', itemId)
    return (after ? query.gt('id', after.id) : query)
      .order('id')
      .limit(PAGE_SIZE)
      .abortSignal(signal)
      .overrideTypes<Item[], { merge: false }>()
  })
}

function readReminders(client: AppClient, signal: AbortSignal, itemId?: string) {
  return readAll<Reminder & { id: string; item_id: string }>((after) => {
    let query = client
      .from('reminders')
      .select('id, item_id, type, minutes_before, days_before, at_time, remind_at', {
        count: 'exact',
      })
    if (itemId !== undefined) query = query.eq('item_id', itemId)
    return (after ? query.gt('id', after.id) : query)
      .order('id')
      .limit(PAGE_SIZE)
      .abortSignal(signal)
      .overrideTypes<(Reminder & { id: string; item_id: string })[], { merge: false }>()
  })
}

function readStates(client: AppClient, signal: AbortSignal, itemId?: string) {
  return readAll<OccurrenceState & { item_id: string }>((after) => {
    let query = client
      .from('occurrence_states')
      .select('item_id, occurrence_key, completed_at, is_cancelled', { count: 'exact' })
    if (itemId !== undefined) query = query.eq('item_id', itemId)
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

async function loadItems(
  client: AppClient,
  signal: AbortSignal,
  itemId?: string,
  withTrash?: boolean,
) {
  // The items must come first. When another device changes a reminder in between, the item then has its
  // old rev, and saving it is a conflict. The other way round, old reminders with the new rev would
  // silently overwrite the change.
  const items = await readItems(client, signal, itemId, withTrash)
  const [reminders, states] = await Promise.all([
    readReminders(client, signal, itemId),
    readStates(client, signal, itemId),
  ])
  const remindersByItem = groupByItem(reminders)
  const statesByItem = groupByItem(states)
  return items.map(
    (item): ItemWithDetails => ({
      ...item,
      reminders: remindersByItem.get(item.id) ?? [],
      states: statesByItem.get(item.id) ?? [],
    }),
  )
}

/**
 * Every item that is not in the trash, as the server has it. Use useItems() on the screen, which adds
 * the taps that are still on their way.
 */
export function itemsQuery(client: AppClient) {
  return queryOptions({
    queryKey: queryKeys.items,
    queryFn: ({ signal }) => loadItems(client, signal),
  })
}

/** The item as it is now, also in the trash, or undefined when it is gone for good. */
export async function loadItem(
  client: AppClient,
  id: string,
): Promise<ItemWithDetails | undefined> {
  return (await loadItems(client, new AbortController().signal, id, true))[0]
}

/** Also after a failure, because a conflict means that the loaded items are old. */
const refresh = ({ client }: MutationFunctionContext) =>
  client.invalidateQueries({ queryKey: queryKeys.items })

/** The mutations below return the changed items, the one that was edited first. */
type ChangedItems = Item[]

export const isOlder = (a: Item, b: Item) =>
  a.rev < b.rev || (a.rev === b.rev && Date.parse(a.updated_at) < Date.parse(b.updated_at))

/**
 * Puts a version of an item into the cache, so that the screen and the next change have it at once.
 * Everything in it must belong to its rev. A newer rev beside older alerts would let the next form
 * overwrite another device without a conflict.
 */
async function storeItem(client: QueryClient, item: ItemWithDetails) {
  // An answer that is on its way can be from before the change.
  await client.cancelQueries({ queryKey: queryKeys.items })
  client.setQueryData<ItemWithDetails[]>(queryKeys.items, (items) => {
    const previous = items?.find(({ id }) => id === item.id)
    if (!items || (previous && isOlder(item, previous))) return items
    if (item.deleted_at !== null) return items.filter((other) => other !== previous)
    return previous
      ? items.map((other) => (other === previous ? item : other))
      : [...items, item]
  })
}

const getCachedItem = (client: QueryClient, itemId: string) =>
  client
    .getQueryData<ItemWithDetails[]>(queryKeys.items)
    ?.find(({ id }) => id === itemId)

const FIELDS = [
  'category_id',
  'title',
  'notes',
  'location',
  'url',
  'course',
  'priority',
  'all_day',
  'start_date',
  'end_date',
  'timezone',
  'rrule',
] as const satisfies (keyof Fields)[]

/** Whether both hold the same for the user. rev can differ, because completing a task raises it. */
export function hasSameFields(a: Fields, b: Fields): boolean {
  const toMs = (time: string | null) => (time === null ? null : Date.parse(time))
  const toKeys = ({ reminders }: Fields) => reminders.map(getAlertKey).sort().join()
  return (
    FIELDS.every((name) => a[name] === b[name]) &&
    toMs(a.start_at) === toMs(b.start_at) &&
    toMs(a.end_at) === toMs(b.end_at) &&
    toKeys(a) === toKeys(b)
  )
}

const MAX_TRIES = 3

interface Change {
  client: AppClient
  /** What the user has seen. When only the rev is newer, it can be changed all the same. */
  isKnown: (version: ItemWithDetails) => boolean
  /** Whether nothing is left to do, because an earlier try arrived. */
  isDone: (version: ItemWithDetails) => boolean
  request: (version: ItemWithDetails) => Promise<ItemWithDetails>
}

/**
 * Changes a version of an item. After a conflict it looks at the version of the server, and tries
 * again when only the rev is newer, for example because a task was completed meanwhile. A
 * ConflictError therefore means that something would be lost.
 */
async function changeItem(
  version: ItemWithDetails,
  { client, isKnown, isDone, request }: Change,
): Promise<ItemWithDetails> {
  for (let tries = 1; ; tries++) {
    try {
      return await request(version)
    } catch (error) {
      if (!(error instanceof ConflictError) || tries === MAX_TRIES) throw error
      const latest = await loadItem(client, version.id)
      if (!latest) throw new NotFoundError('PT404')
      if (isDone(latest)) return latest
      if (!isKnown(latest)) throw error
      version = latest
    }
  }
}

const getOnly = (rows: ChangedItems): Item => {
  const [row] = rows
  if (!row) throw new NotFoundError('PT404')
  return row
}

/** Creates an item, or changes one without repeats, exactly as told. Forms use saveFormMutation. */
export function saveItemMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (payload: NewItem | ItemChange) => sendItem(client, payload),
    onSettled: (_data, _error, _payload, _result, context) => {
      // Not awaited, here and below: the change is done, however long the reading takes.
      void refresh(context)
    },
  })
}

const sendItem = (client: AppClient, payload: NewItem | ItemChange) =>
  send(client.rpc('save_item', { payload }).overrideTypes<ChangedItems, { merge: false }>())

export interface FormSave {
  /** The version that the user edited, or the id for a new item. It stays the same for all tries. */
  item: ItemWithDetails | { id: string }
  fields: Fields
  /** What earlier tries of the same form sent. One can have arrived although its answer was lost. */
  tried: readonly Fields[]
}

const UNIQUE_VIOLATION = '23505'

/** Saves a form. A lost answer never creates an item twice or looks like a change by someone else. */
export function saveFormMutation(client: AppClient) {
  return mutationOptions({
    async mutationFn(
      { item, fields, tried }: FormSave,
      { client: queryClient },
    ): Promise<ItemWithDetails> {
      const { reminders } = fields
      const base = 'rev' in item ? item : undefined
      const isKnown = (version: ItemWithDetails) =>
        version.deleted_at === null &&
        [fields, ...tried, ...(base ? [base] : [])].some((known) => hasSameFields(known, version))
      const isDone = (version: ItemWithDetails) =>
        version.deleted_at === null && hasSameFields(fields, version)

      const cached = getCachedItem(queryClient, item.id)
      let version = cached && isKnown(cached) ? cached : base
      if (!version) {
        try {
          const row = getOnly(await sendItem(client, { ...fields, id: item.id }))
          return { ...row, reminders, states: [] }
        } catch (error) {
          if (!(error instanceof DataError) || error.code !== UNIQUE_VIOLATION) throw error
          version = await loadItem(client, item.id)
          if (version?.deleted_at !== null) throw new NotFoundError('PT404')
          if (isDone(version)) return version
          if (!isKnown(version)) throw new ConflictError('PT409')
        }
      }
      return changeItem(version, {
        client,
        isKnown,
        isDone,
        async request(current) {
          const row = getOnly(
            await sendItem(client, {
              ...fields,
              id: current.id,
              expected_rev: current.rev,
              expected_updated_at: current.updated_at,
            }),
          )
          return { ...row, reminders, states: current.states }
        },
      })
    },
    onSuccess: (item, _save, _result, context) => storeItem(context.client, item),
    onSettled: (_data, _error, _save, _result, context) => {
      void refresh(context)
    },
  })
}

/** Moves an item to the trash, or brings it back. Returns it with what Undo needs. */
export function setItemDeletedMutation(client: AppClient) {
  return mutationOptions({
    mutationFn(
      { item, deleted }: { item: ItemWithDetails; deleted: boolean },
      { client: queryClient },
    ) {
      const isKnown = (version: ItemWithDetails) => hasSameFields(version, item)
      const cached = getCachedItem(queryClient, item.id)
      return changeItem(cached && isKnown(cached) ? cached : item, {
        client,
        isKnown,
        isDone: (version) => (version.deleted_at !== null) === deleted,
        async request(version) {
          const row = getOnly(
            await send(
              client
                .rpc('set_item_deleted', {
                  p_item_id: item.id,
                  p_deleted: deleted,
                  p_expected_rev: version.rev,
                })
                .overrideTypes<ChangedItems, { merge: false }>(),
            ),
          )
          return { ...row, reminders: version.reminders, states: version.states }
        },
      })
    },
    onSuccess: (item, _change, _result, context) => storeItem(context.client, item),
    onSettled: (_data, _error, _item, _result, context) => {
      void refresh(context)
    },
  })
}

export interface Completion {
  itemId: string
  key: string
  completed: boolean
}

function withCompletion(
  states: readonly OccurrenceState[],
  { key, completed }: Completion,
  time: number,
): OccurrenceState[] {
  const others = states.filter(({ occurrence_key }) => occurrence_key !== key)
  if (!completed) return others
  const previous = states.find(({ occurrence_key }) => occurrence_key === key)
  const completed_at = previous?.completed_at ?? new Date(time).toISOString()
  return [...others, { occurrence_key: key, completed_at, is_cancelled: false }]
}

const COMPLETION_KEY = ['set-completed']

/** useItems() shows it at once, and no longer when it fails. The cache holds what the server has. */
export function setCompletedMutation(client: AppClient) {
  return mutationOptions({
    mutationKey: COMPLETION_KEY,
    // One after the other, so that the last tap wins.
    scope: { id: 'set-completed' },
    mutationFn: (occurrence: Completion) =>
      send(
        client
          .rpc('set_occurrence_completed', {
            p_item_id: occurrence.itemId,
            p_key: occurrence.key,
            p_completed: occurrence.completed,
          })
          .overrideTypes<ChangedItems, { merge: false }>(),
      ),
    async onSuccess([row], occurrence, _result, { client: queryClient }) {
      await queryClient.cancelQueries({ queryKey: queryKeys.items })
      queryClient.setQueryData<ItemWithDetails[]>(queryKeys.items, (items) =>
        items?.map((item) => {
          if (item.id !== occurrence.itemId || (row && isOlder(row, item))) return item
          // Without the new rev: it can include a change by another device that is not here yet. The
          // old one only makes the next change look at the server first.
          return { ...item, states: withCompletion(item.states, occurrence, Date.now()) }
        }),
      )
    },
    // Only the last of several taps loads the items again.
    onSettled: (_data, _error, _occurrence, _result, context) => {
      if (context.client.isMutating({ mutationKey: COMPLETION_KEY }) === 1) void refresh(context)
    },
  })
}

/** The items with the taps on their way. Of several for the same occurrence, the last one counts. */
export function useItems(client: AppClient) {
  const query = useQuery(itemsQuery(client))
  const taps = useMutationState({
    filters: { mutationKey: COMPLETION_KEY, status: 'pending' },
    select: ({ state }) => ({
      ...(state.variables as Completion),
      time: state.submittedAt,
    }),
  })
  const { data } = query
  const items = useMemo(() => {
    if (!data || taps.length === 0) return data
    return data.map((item) => {
      const own = taps.filter(({ itemId }) => itemId === item.id)
      if (own.length === 0) return item
      const states = own.reduce<OccurrenceState[]>(
        (current, tap) => withCompletion(current, tap, tap.time),
        item.states,
      )
      return { ...item, states }
    })
  }, [data, taps])
  return { query, items }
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
