import {
  mutationOptions,
  notifyManager,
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
import { ConflictError, DataError, isLost, NotFoundError } from './errors'
import { queryKeys } from './keys'
import { SAVE_KEY, startReading, waitForSaves, waitForSavesIn } from './pendingSaves'
import {
  countReplacements,
  followReplacements,
  hasOccurrence,
  type OccurrenceAddress,
} from './replacedOccurrences'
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
    async queryFn({ signal, client: queryClient }) {
      for (;;) {
        const endReading = startReading()
        const items = await loadItems(client, signal)
        const known = queryClient.getQueryData<ItemWithDetails[]>(queryKeys.items)
        const getRev = (list: ItemWithDetails[], itemId: string) =>
          list.find(({ id }) => id === itemId)?.rev
        const isChanged = (id: string) => known !== undefined && getRev(known, id) !== getRev(items, id)
        if (!signal.aborted && (await waitForSavesIn(queryClient, isChanged))) continue
        if (!signal.aborted) endReading()
        return items
      }
    },
  })
}

/**
 * Reads the items again and ends when the screen has them. Call it before what listens on the window for
 * the return to the app, so that both wait for the same requests. Rejects when they fail.
 */
export async function reloadItems(client: AppClient, queryClient: QueryClient): Promise<void> {
  await queryClient.query(itemsQuery(client))
  // Components hear about it in a task of its own, which is before this one.
  await new Promise<void>((resolve) => {
    notifyManager.schedule(resolve)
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
export const refresh = ({ client }: MutationFunctionContext) =>
  client.invalidateQueries({ queryKey: queryKeys.items })

/** The mutations below return the changed items, the one that was edited first. */
export type ChangedItems = Item[]

export const isOlder = (a: Item, b: Item) =>
  a.rev < b.rev || (a.rev === b.rev && Date.parse(a.updated_at) < Date.parse(b.updated_at))

function withItem(items: ItemWithDetails[], item: ItemWithDetails): ItemWithDetails[] {
  const previous = items.find(({ id }) => id === item.id)
  if (previous && isOlder(item, previous)) return items
  if (item.deleted_at !== null) return items.filter((other) => other !== previous)
  return previous ? items.map((other) => (other === previous ? item : other)) : [...items, item]
}

/**
 * Deletions of occurrences whose answer was lost, with the rev that they were for. A name starts with the id
 * of the item. They are forgotten when another change of that item succeeds, and at the end of the session.
 */
let lostDeletions: ReadonlyMap<string, number> = new Map()
export function forgetLostDeletions(ids?: readonly string[]) {
  lostDeletions = new Map(
    [...lostDeletions].filter(([name]) => ids?.every((id) => !name.startsWith(id)) ?? false),
  )
}

/**
 * Puts versions of items into the cache in one step, so that the screen and the next change have them at
 * once. Everything in one must belong to its rev. A newer rev beside older alerts would let the next form
 * overwrite another device without a conflict.
 */
export async function storeItems(client: QueryClient, ...changed: ItemWithDetails[]) {
  forgetLostDeletions(changed.map(({ id }) => id))
  // An answer that is on its way can be from before the change.
  await client.cancelQueries({ queryKey: queryKeys.items })
  client.setQueryData<ItemWithDetails[]>(
    queryKeys.items,
    (items) => items && changed.reduce(withItem, items),
  )
}

export const getCachedItem = (client: QueryClient, itemId: string) =>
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

export const MAX_TRIES = 3

interface Change {
  client: AppClient
  /** What the user has seen. When only the rev is newer, it can be changed all the same. */
  isKnown: (version: ItemWithDetails) => boolean
  /** Whether nothing is left to do, because an earlier try arrived. */
  isDone: (version: ItemWithDetails) => boolean | Promise<boolean>
  request: (version: ItemWithDetails) => Promise<ItemWithDetails>
}

/**
 * Changes a version of an item. After a conflict it looks at the version of the server, and tries
 * again when only the rev is newer, for example because a task was completed meanwhile. A
 * ConflictError therefore means that something would be lost.
 */
export async function changeItem(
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
      if (await isDone(latest)) return latest
      if (!isKnown(latest)) throw error
      version = latest
    }
  }
}

/** Like changeItem, but when the answer to it is lost, it looks once whether the change has arrived. */
async function changeAndLook(version: ItemWithDetails, change: Change): Promise<ItemWithDetails> {
  try {
    return await changeItem(version, change)
  } catch (error) {
    if (!isLost(error)) throw error
    const latest = await loadItem(change.client, version.id).catch(() => undefined)
    if (latest && (await change.isDone(latest))) return latest
    throw error
  }
}

/**
 * Whether the last change of a series has given occurrences to another item. That one is created in the
 * same transaction, so both have the same time. A deletion creates nothing.
 */
async function hasSplit(client: AppClient, { rev_changed_at }: Item): Promise<boolean> {
  const rows = await send(
    client.from('items').select('id').eq('created_at', rev_changed_at).limit(1),
  )
  return rows.length > 0
}

/**
 * For deleting an occurrence. When it is gone already, that counts as done only if the lost request of an
 * earlier try has done it, and is a NotFoundError otherwise: Undo would bring it back beside what an edit
 * has made of it. Such a request has raised the rev once, and nothing has changed the item since.
 */
export async function deleteOwn(
  version: ItemWithDetails,
  /** The same for every try to delete the same thing */
  name: string,
  { request, isDone, ...change }: Change,
): Promise<ItemWithDetails> {
  const isOwn = async (latest: ItemWithDetails) => {
    if (!(await isDone(latest))) {
      if (latest.deleted_at !== null) throw new NotFoundError('PT404')
      return false
    }
    const lostRev = lostDeletions.get(name)
    const canBeOwn = lostRev !== undefined && latest.rev === lostRev + 1
    if (!canBeOwn || (await hasSplit(change.client, latest))) throw new NotFoundError('PT404')
    return true
  }
  if (await isOwn(version)) return version
  return changeAndLook(version, {
    ...change,
    isDone: isOwn,
    async request(current) {
      try {
        return await request(current)
      } catch (error) {
        // An earlier one was for an older version, in which it was not deleted, so it has not arrived.
        if (isLost(error)) lostDeletions = new Map([...lostDeletions, [name, current.rev]])
        throw error
      }
    },
  })
}

export const getOnly = (rows: ChangedItems): Item => {
  const [row] = rows
  if (!row) throw new NotFoundError('PT404')
  return row
}

/** Creates an item, or changes all of one, exactly as told. Forms use saveFormMutation. */
export function saveItemMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (payload: NewItem | ItemChange) => sendItem(client, payload),
    onSettled: (_data, _error, _payload, _result, context) => {
      // Not awaited, here and below: the change is done, however long the reading takes.
      void refresh(context)
    },
  })
}

export const sendItem = (client: AppClient, payload: NewItem | ItemChange) =>
  send(client.rpc('save_item', { payload }).overrideTypes<ChangedItems, { merge: false }>())

export interface FormSave {
  /** The version that the user edited, or the id for a new item. It stays the same for all tries. */
  item: ItemWithDetails | { id: string }
  fields: Fields
  /** What earlier tries of the same form sent. One can have arrived although its answer was lost. */
  tried: readonly Fields[]
}

export const UNIQUE_VIOLATION = '23505'

/** Saves a form. A lost answer never creates an item twice or looks like a change by someone else. */
export function saveFormMutation(client: AppClient) {
  return mutationOptions({
    mutationKey: SAVE_KEY,
    async mutationFn(
      { item, fields, tried }: FormSave,
      { client: queryClient },
    ): Promise<ItemWithDetails> {
      const { reminders } = fields
      const base = 'rev' in item ? item : undefined
      const isKnown = (version: ItemWithDetails) => {
        // Moving it to the trash raises the rev, so the server calls that a conflict.
        if (version.deleted_at !== null) throw new NotFoundError('PT404')
        return [fields, ...tried, ...(base ? [base] : [])].some((known) =>
          hasSameFields(known, version),
        )
      }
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
    onSuccess: (item, _save, _result, context) => storeItems(context.client, item),
    onSettled: (_data, _error, _save, _result, context) => {
      void refresh(context)
    },
  })
}

export interface Deletion {
  item: ItemWithDetails
  deleted: boolean
}

export function setItemDeleted(
  client: AppClient,
  queryClient: QueryClient,
  { item, deleted }: Deletion,
  apply = deleted ? changeAndLook : changeItem,
): Promise<ItemWithDetails> {
  const isKnown = (version: ItemWithDetails) => hasSameFields(version, item)
  const cached = getCachedItem(queryClient, item.id)
  return apply(cached && isKnown(cached) ? cached : item, {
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
}

/** Moves an item to the trash, or brings it back. Returns it with what Undo needs. */
export function setItemDeletedMutation(client: AppClient) {
  return mutationOptions({
    mutationFn: (deletion: Deletion, context) => setItemDeleted(client, context.client, deletion),
    onSuccess: (item, _change, _result, context) => storeItems(context.client, item),
    onSettled: (_data, _error, _item, _result, context) => {
      void refresh(context)
    },
  })
}

export interface Completion {
  itemId: string
  key: string
  completed: boolean
  /** When it was completed before, for Undo. Otherwise it is completed now. */
  completedAt?: string
  /** How many replacements there were at the tap, to find an occurrence that has moved since then */
  since?: number
}

/** The tap at the place where its occurrence is now */
const followTap = <Tap extends Completion>(tap: Tap): Tap & OccurrenceAddress => ({
  ...tap,
  ...followReplacements({ id: tap.itemId, key: tap.key }, tap.since ?? countReplacements()),
})

function withCompletion(
  states: readonly OccurrenceState[],
  { key, completed, completedAt }: Omit<Completion, 'itemId' | 'since'>,
  time: number,
): OccurrenceState[] {
  const others = states.filter(({ occurrence_key }) => occurrence_key !== key)
  if (!completed) return others
  const previous = states.find(({ occurrence_key }) => occurrence_key === key)
  const completed_at = previous?.completed_at ?? completedAt ?? new Date(time).toISOString()
  return [...others, { occurrence_key: key, completed_at, is_cancelled: false }]
}

const COMPLETION_KEY = ['set-completed']

/** useItems() shows it at once, and no longer when it fails. The cache holds what the server has. */
export function setCompletedMutation(client: AppClient) {
  return mutationOptions({
    mutationKey: COMPLETION_KEY,
    // One after the other, so that the last tap wins.
    scope: { id: 'set-completed' },
    async mutationFn(tap: Completion, { client: queryClient }) {
      let occurrence = followTap(tap)
      // The item that has it after that can be on its way too.
      for (let waitedId = ''; waitedId !== occurrence.id;) {
        waitedId = occurrence.id
        await waitForSaves(queryClient, waitedId, tap.since)
        occurrence = followTap(tap)
      }
      const { id, key, completed, completedAt } = occurrence
      if (id !== tap.itemId || key !== tap.key) {
        const item = getCachedItem(queryClient, id)
        if (!item || !hasOccurrence(item, key)) throw new NotFoundError('')
      }
      const [row] = await send(
        client
          .rpc('set_occurrence_completed', {
            p_item_id: id,
            p_key: key,
            p_completed: completed,
            ...(completedAt !== undefined && { p_completed_at: completedAt }),
          })
          .overrideTypes<ChangedItems, { merge: false }>(),
      )
      return { row, occurrence }
    },
    async onSuccess({ row, occurrence }, _tap, _result, { client: queryClient }) {
      await queryClient.cancelQueries({ queryKey: queryKeys.items })
      queryClient.setQueryData<ItemWithDetails[]>(queryKeys.items, (items) =>
        items?.map((item) => {
          if (item.id !== occurrence.id || (row && isOlder(row, item))) return item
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
    const current = taps.map(followTap)
    return data.map((item) => {
      const own = current.filter(({ id }) => id === item.id)
      if (own.length === 0) return item
      const states = own.reduce<OccurrenceState[]>(
        (states, tap) => withCompletion(states, tap, tap.time),
        item.states,
      )
      return { ...item, states }
    })
  }, [data, taps])
  return { query, items }
}
