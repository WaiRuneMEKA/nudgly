import { mutationOptions, type QueryClient } from '@tanstack/react-query'
import { addDays, isLocalDate } from '../../shared/localTime'
import {
  getFirstOccurrence,
  getOccurrencesByDate,
  SINGLE_KEY,
  type OccurrenceState,
} from '../../shared/recurrence'
import { getStartDate, hasMovedAlike } from '../../shared/repeatChoices'
import { getRepeatPattern, parseRepeatRule } from '../../shared/repeatRule'
import type { AppClient } from '../lib/supabase'
import { ConflictError, DataError, NotFoundError } from './errors'
import {
  changeItem,
  deleteOwn,
  getCachedItem,
  getOnly,
  hasSameFields,
  loadItem,
  MAX_TRIES,
  refresh,
  sendItem,
  setItemDeleted,
  storeItems,
  UNIQUE_VIOLATION,
  type ChangedItems,
  type Fields,
  type Item,
  type ItemWithDetails,
} from './items'
import { rememberContinuedSave, rememberUnreadSave, SAVE_KEY } from './pendingSaves'
import {
  hasOccurrence,
  rememberReplacement,
  type Later,
  type OccurrenceAddress,
} from './replacedOccurrences'
import { send } from './request'

/** One occurrence of a series, or that one and all later ones. */
export type Scope = 'this_only' | 'all_future'

/** What a try to save sent. */
export interface OccurrenceTry {
  scope: Scope
  /** With the schedule of the occurrence. The rule is the one for all future, and does not count otherwise. */
  fields: Fields
}

export interface OccurrenceSave extends OccurrenceTry {
  /** The version of the series that the user edited. */
  item: ItemWithDetails
  key: string
  /** For the item that takes over the occurrence. It stays the same for all tries of a form. */
  newId: string
  /** What earlier tries of the same form sent. One can have arrived although its answer was lost. */
  tried: readonly OccurrenceTry[]
}

/** Where the occurrence is after it was saved. */
export interface SavedOccurrence extends OccurrenceAddress {
  /** Where an earlier try had put it, when that one arrived without an answer. */
  before?: OccurrenceAddress
  /** All items that changed, complete. Empty when they could not be read after saving. */
  items: ItemWithDetails[]
}

const getFirstKey = (item: Item) =>
  item.rrule === null ? SINGLE_KEY : (getStartDate(item) ?? SINGLE_KEY)

/** What a change of all future ones, from one that is at newKey now, has made of the later ones */
const getLater = (
  { rrule }: Item,
  key: string,
  after: Pick<Item, 'rrule'>,
  newKey: string,
): Later =>
  rrule !== null &&
  isLocalDate(key) &&
  isLocalDate(newKey) &&
  hasMovedAlike(rrule, after.rrule, key, newKey)
    ? 'moved'
    : 'unknown'

/** One occurrence alone does not repeat. */
const toSent = ({ scope, fields }: OccurrenceTry): OccurrenceTry => ({
  scope,
  fields: scope === 'this_only' ? { ...fields, rrule: null } : fields,
})

const isCancelled = ({ states }: ItemWithDetails, key: string) =>
  states.some(({ occurrence_key, is_cancelled }) => occurrence_key === key && is_cancelled)

export interface LocatedOccurrence extends OccurrenceAddress {
  /** The version of the item that has the occurrence now */
  item: ItemWithDetails
  /** Whether it is what the user edited or tried to save. Someone else can have changed it otherwise. */
  isOwn: boolean
  /** Whether a try has taken it out of the series, which goes on without it. */
  isAlone: boolean
  /** What is left of the series when the occurrence is in another item now */
  rest?: ItemWithDetails | undefined
}

/**
 * Where an occurrence is after tries to save it that had no answer: every one of them can have given it
 * another item or date. The server has to say it, because a date can belong to another occurrence now.
 */
export async function locateOccurrence(
  client: AppClient,
  { item, key, newId, tried }: Pick<OccurrenceSave, 'item' | 'key' | 'newId' | 'tried'>,
): Promise<LocatedOccurrence | undefined> {
  const [created, latest] = await Promise.all([loadItem(client, newId), loadItem(client, item.id)])
  const isTried = (version: ItemWithDetails, scope: Scope) =>
    tried
      .map(toSent)
      .some((one) => one.scope === scope && hasSameFields(one.fields, version))
  const toStart = (version: ItemWithDetails, isOwn: boolean, isAlone = false) => ({
    item: version,
    id: version.id,
    key: getFirstKey(version),
    isOwn: isOwn && version.deleted_at === null,
    isAlone,
  })
  if (created) {
    const isAlone = latest?.deleted_at !== null || isCancelled(latest, key)
    const isOwn = isTried(created, isAlone ? 'this_only' : 'all_future')
    return { ...toStart(created, isOwn, isAlone), rest: latest }
  }
  if (!latest) return undefined
  const isUntouched = hasSameFields(latest, item)
  // At the first occurrence that is left, all_future changes the item itself.
  if (!isUntouched && isTried(latest, 'all_future')) return toStart(latest, true)
  const isOwn = isUntouched && hasOccurrence(latest, key)
  return { item: latest, id: latest.id, key, isOwn, isAlone: false }
}

type FailedSave = Pick<OccurrenceSave, 'item' | 'key' | 'newId' | 'tried'>
/**
 * What did not succeed, until the session ends. A try can have arrived although its answer was lost, and
 * then the list can still be from before it, also after its form was closed.
 */
let failedSaves: readonly FailedSave[] = []
export function forgetFailedSaves() {
  failedSaves = []
}

/** Null when no try to save this version has failed. A newer one shows what the tries did. */
async function locateAfterFailure(
  client: AppClient,
  item: ItemWithDetails,
  key: string,
): Promise<LocatedOccurrence | undefined | null> {
  const failed = failedSaves.filter(
    (save) => save.item.id === item.id && save.key === key && hasSameFields(save.item, item),
  )
  if (failed.length === 0) return null
  const all = await Promise.all(failed.map((save) => locateOccurrence(client, save)))
  // Of several forms, only one can have arrived.
  return (
    all.find((located) => located && located.id !== item.id) ??
    all.find((located) => located?.isOwn) ??
    all[0]
  )
}

/**
 * Saves an occurrence of a series. Like saveFormMutation, it tries again when only the rev is newer, and
 * a lost answer never creates an item twice or looks like a change by someone else.
 *
 * A ConflictError means that something would be lost, also when an earlier try with the other scope has
 * arrived. A NotFoundError means that the occurrence or the chosen calendar is gone.
 */
export function editOccurrenceMutation(client: AppClient) {
  /** Which states move is decided by the database, so both items are read again. */
  async function readChanged(ids: string[]): Promise<ItemWithDetails[]> {
    const read = () => Promise.all(ids.map((id) => loadItem(client, id)))
    try {
      const items = await read().catch(read)
      return items.filter((item) => item !== undefined)
    } catch {
      // It is saved all the same. The list, which is read next, has it then.
      return []
    }
  }

  async function save(
    { item, key, newId, tried, ...own }: OccurrenceSave,
    queryClient: QueryClient,
  ): Promise<SavedOccurrence> {
    const { scope, fields } = toSent(own)
    const tries = [{ scope, fields }, ...tried.map(toSent)]
    const isTried = (version: ItemWithDetails, itsScope: Scope) =>
      tries.some((one) => one.scope === itsScope && hasSameFields(one.fields, version))

    /** An earlier try has arrived. What was typed since then changes the item that it made. */
    const continueWith = async (
      version: ItemWithDetails,
      itsScope: Scope,
      rest: ItemWithDetails | undefined,
    ): Promise<SavedOccurrence> => {
      if (version.deleted_at !== null) throw new NotFoundError('PT404')
      if (itsScope !== scope || !isTried(version, scope)) throw new ConflictError('PT409')
      const isDone = (latest: ItemWithDetails) =>
        latest.deleted_at === null && hasSameFields(fields, latest)
      const before = { id: version.id, key: getFirstKey(version) }
      let saved = version
      if (!isDone(version)) {
        const changed = await changeItem(version, {
          client,
          isKnown: (latest) => latest.deleted_at === null && isTried(latest, scope),
          isDone,
          async request({ id, rev, updated_at, reminders, states }) {
            const row = getOnly(
              await sendItem(client, {
                ...fields,
                id,
                expected_rev: rev,
                expected_updated_at: updated_at,
              }),
            )
            return { ...row, reminders, states }
          },
        })
        const [read] = await readChanged([changed.id])
        if (!read) return { id: changed.id, key: getFirstKey(changed), before, items: [] }
        saved = read
      }
      const items = rest ? [saved, rest] : [saved]
      return { id: saved.id, key: getFirstKey(saved), before, items }
    }

    const isKnown = (version: ItemWithDetails) =>
      version.deleted_at === null && hasSameFields(version, item)
    const cached = getCachedItem(queryClient, item.id)
    let version = cached && isKnown(cached) ? cached : item
    for (let count = 1; ; count++) {
      try {
        const rows = await send(
          client
            .rpc('edit_occurrence', {
              p_item_id: item.id,
              p_key: key,
              p_scope: scope,
              p_expected_rev: version.rev,
              p_expected_updated_at: version.updated_at,
              p_new_id: newId,
              payload: fields,
            })
            .overrideTypes<ChangedItems, { merge: false }>(),
        )
        const row = getOnly(rows)
        return {
          id: row.id,
          key: getFirstKey(row),
          items: await readChanged(rows.map(({ id }) => id)),
        }
      } catch (error) {
        const canHaveArrived =
          error instanceof ConflictError ||
          error instanceof NotFoundError ||
          (error instanceof DataError && error.code === UNIQUE_VIOLATION)
        if (!canHaveArrived || count === MAX_TRIES) throw error

        const [created, latest] = await Promise.all([
          loadItem(client, newId),
          loadItem(client, item.id),
        ])
        if (created) {
          const wasAlone = latest?.deleted_at !== null || isCancelled(latest, key)
          try {
            return await continueWith(created, wasAlone ? 'this_only' : 'all_future', latest)
          } catch (failure) {
            // Loading the new version has to find it.
            const address = { id: newId, key: getFirstKey(created) }
            const later = wasAlone ? 'unchanged' : getLater(item, key, created, address.key)
            rememberReplacement({ id: item.id, key }, address, later)
            throw failure
          }
        }
        if (latest?.deleted_at !== null) throw new NotFoundError('PT404')
        if (isKnown(latest)) {
          // Without the occurrence, or because the calendar is gone
          if (!hasOccurrence(latest, key) || error instanceof NotFoundError) {
            throw new NotFoundError('PT404')
          }
          version = latest
          continue
        }
        // At the first occurrence that is left, all_future changes the item itself.
        if (isTried(latest, 'all_future')) {
          return await continueWith(latest, 'all_future', undefined)
        }
        throw hasOccurrence(latest, key) ? new ConflictError('PT409') : new NotFoundError('PT404')
      }
    }
  }

  return mutationOptions({
    mutationKey: SAVE_KEY,
    async mutationFn(occurrence: OccurrenceSave, { client: queryClient }) {
      const { item, key, newId, tried, scope, fields } = occurrence
      try {
        const saved = await save(occurrence, queryClient)
        failedSaves = failedSaves.filter((other) => other.item.id !== item.id || other.key !== key)
        return saved
      } catch (error) {
        failedSaves = [
          ...failedSaves.filter((other) => other.newId !== newId),
          { item, key, newId, tried: [...tried, { scope, fields }] },
        ]
        throw error
      }
    },
    async onSuccess(
      { id, key: newKey, before, items },
      { item, key, newId, scope, fields },
      _result,
      context,
    ) {
      await storeItems(context.client, ...items)
      // In the same step, so that no page looks for one without the other.
      const address = { id, key: newKey }
      // After an earlier try, a later date can be from before or after that one, and nobody knows which.
      const laterOfAll = before ? 'unknown' : getLater(item, key, fields, newKey)
      const later = scope === 'this_only' ? 'unchanged' : laterOfAll
      rememberReplacement({ id: item.id, key }, address, later, before)
      // A page without a date shows the first occurrence that is left.
      if (key === getFirstOccurrence(item, item.states)?.key) {
        rememberReplacement({ id: item.id, key: SINGLE_KEY }, address)
      }
      rememberReplacement({ id: newId, key: SINGLE_KEY }, address)
      if (before) rememberContinuedSave({ item, newId })
      if (items.length === 0) rememberUnreadSave({ item, newId })
    },
    onSettled: (_data, _error, _save, _result, context) => {
      void refresh(context)
    },
  })
}

export interface OccurrenceToDelete {
  /** The version that the user has seen. */
  item: ItemWithDetails
  key: string
  scope: Scope
}

/** What Undo needs. */
export interface DeletedOccurrence extends OccurrenceToDelete {
  /** The series without the occurrence, or in the trash when nothing else was left. */
  rest: ItemWithDetails
  /** The series that the occurrence had left before, by a try to save it whose answer was lost */
  left?: ItemWithDetails | undefined
}

function withCancelled(states: readonly OccurrenceState[], key: string): OccurrenceState[] {
  const previous = states.find(({ occurrence_key }) => occurrence_key === key)
  return [
    ...states.filter((state) => state !== previous),
    { occurrence_key: key, completed_at: previous?.completed_at ?? null, is_cancelled: true },
  ]
}

const withRestored = (states: readonly OccurrenceState[], key: string): OccurrenceState[] =>
  states.flatMap((state) => {
    if (state.occurrence_key !== key || !state.is_cancelled) return [state]
    return state.completed_at === null ? [] : [{ ...state, is_cancelled: false }]
  })

/** Whether the item is as after deleting the occurrence. An edit can leave the same behind. */
function isDeleted(version: ItemWithDetails, { key, scope }: Omit<OccurrenceToDelete, 'item'>) {
  if (version.deleted_at !== null) {
    // It goes to the trash only when nothing else is left.
    const states = scope === 'this_only' ? withCancelled(version.states, key) : version.states
    // An item in the trash has no occurrences.
    const first = getFirstOccurrence({ ...version, deleted_at: null }, states)?.key
    return first === (scope === 'this_only' ? undefined : key)
  }
  if (scope === 'this_only') return isCancelled(version, key)
  const until = version.rrule === null ? null : parseRepeatRule(version.rrule)?.until
  // An earlier end comes from something else, such as a change of all later ones from there.
  return until === addDays(key, -1)
}

/**
 * Deletes one occurrence, or that one and all later ones. It ends with what Undo needs. A
 * NotFoundError means that another device has changed or deleted the occurrence. After a try to save it
 * that has failed, the server says where it is, and nothing is deleted when it is not certain what is meant.
 */
export function deleteOccurrenceMutation(client: AppClient) {
  async function remove(
    { item, key, scope }: OccurrenceToDelete,
    queryClient: QueryClient,
  ): Promise<DeletedOccurrence> {
    const isKnown = (version: ItemWithDetails) =>
      version.deleted_at === null && hasSameFields(version, item)
    const cached = getCachedItem(queryClient, item.id)
    const version = cached && isKnown(cached) ? cached : item
    const rest = await deleteOwn(version, `${item.id} ${key} ${scope}`, {
      client,
      isKnown,
      isDone: (version) => isDeleted(version, { key, scope }),
      async request(version) {
        if (!hasOccurrence(version, key)) throw new NotFoundError('PT404')
        const row = getOnly(
          await send(
            client
              .rpc('delete_occurrence', {
                p_item_id: item.id,
                p_key: key,
                p_scope: scope,
                p_expected_rev: version.rev,
              })
              .overrideTypes<ChangedItems, { merge: false }>(),
          ),
        )
        const { reminders, states } = version
        const isWhole = row.deleted_at !== null
        return {
          ...row,
          reminders,
          // Ending a series keeps its later states, for Undo.
          states: scope === 'this_only' && !isWhole ? withCancelled(states, key) : states,
        }
      },
    })
    return { item, key, scope, rest }
  }

  return mutationOptions({
    async mutationFn(
      occurrence: OccurrenceToDelete,
      { client: queryClient },
    ): Promise<DeletedOccurrence> {
      const { item: seen, key: seenKey, scope } = occurrence
      const located = await locateAfterFailure(client, seen, seenKey)
      if (located === null) return remove(occurrence, queryClient)
      if (!located) throw new NotFoundError('PT404')
      const { item, key, isOwn, isAlone, rest: left } = located
      // No try to save it has arrived, but one to delete it can have.
      const isSameAddress = item.id === seen.id && key === seenKey
      if (isSameAddress && isDeleted(item, occurrence)) return remove(occurrence, queryClient)
      // All later ones are in another item than this one, which was saved alone.
      const isUnclear = !isOwn || (isAlone && scope === 'all_future')
      // What is in the trash can be there because of an earlier try to delete it.
      if (item.deleted_at === null && isUnclear) {
        // The user has to see what is there now.
        await storeItems(queryClient, item, ...(left ? [left] : []))
        const later = isAlone ? 'unchanged' : getLater(seen, seenKey, item, key)
        rememberReplacement({ id: seen.id, key: seenKey }, { id: item.id, key }, later)
        throw new ConflictError('PT409')
      }
      if (item.rrule !== null) return { ...(await remove({ item, key, scope }, queryClient)), left }
      const rest = await setItemDeleted(client, queryClient, { item, deleted: true }, (version, change) =>
        deleteOwn(version, item.id, change),
      )
      return { item, key, scope, rest, left }
    },
    onSuccess: ({ rest, left }, _occurrence, _result, context) =>
      storeItems(context.client, rest, ...(left ? [left] : [])),
    onSettled: (_data, _error, _occurrence, _result, context) => {
      void refresh(context)
    },
  })
}

/** Brings back what deleteOccurrenceMutation has deleted, with every completion and its time. */
export function restoreOccurrenceMutation(client: AppClient) {
  return mutationOptions({
    mutationFn(
      { item, key, scope, rest }: DeletedOccurrence,
      { client: queryClient },
    ): Promise<ItemWithDetails> {
      if (rest.deleted_at !== null) {
        return setItemDeleted(client, queryClient, { item: rest, deleted: false })
      }
      // Whatever else changed in the series, one occurrence can come back while its date is still there. In
      // a series with other dates, that one can belong to another occurrence.
      const hasDate = (version: ItemWithDetails) =>
        version.rrule !== null &&
        rest.rrule !== null &&
        getRepeatPattern(version.rrule) === getRepeatPattern(rest.rrule) &&
        getStartDate(version) === getStartDate(rest) &&
        getOccurrencesByDate(version, [], key, key).length > 0
      const isKnown = (version: ItemWithDetails) =>
        version.deleted_at === null &&
        (scope === 'this_only'
          ? hasDate(version) && isCancelled(version, key)
          : hasSameFields(version, rest))
      const isDone = (version: ItemWithDetails) =>
        version.deleted_at === null &&
        (scope === 'this_only'
          ? hasDate(version) && !isCancelled(version, key)
          : version.rrule === item.rrule)
      const cached = getCachedItem(queryClient, item.id)
      return changeItem(cached && isKnown(cached) ? cached : rest, {
        client,
        isKnown,
        isDone,
        async request(version) {
          const { id, rev, updated_at, reminders, states } = version
          if (scope === 'all_future') {
            const row = getOnly(
              await sendItem(client, {
                id,
                expected_rev: rev,
                expected_updated_at: updated_at,
                rrule: item.rrule,
              }),
            )
            return { ...row, reminders, states }
          }
          const row = getOnly(
            await send(
              client
                .rpc('restore_occurrence', { p_item_id: id, p_key: key, p_expected_rev: rev })
                .overrideTypes<ChangedItems, { merge: false }>(),
            ),
          )
          return { ...row, reminders, states: withRestored(states, key) }
        },
      })
    },
    onSuccess: (item, _deleted, _result, context) => storeItems(context.client, item),
    onSettled: (_data, _error, _deleted, _result, context) => {
      void refresh(context)
    },
  })
}
