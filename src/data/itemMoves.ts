import {
  mutationOptions,
  notifyManager,
  useMutation,
  useMutationState,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'
import { convertAlerts } from '../../shared/alertChoices'
import { isLocalDate } from '../../shared/localTime'
import { getOccurrencesByDate, SINGLE_KEY } from '../../shared/recurrence'
import { moveRepeatRule } from '../../shared/repeatChoices'
import { getOccurrenceItem, type ScheduleColumns } from '../../shared/schedule'
import { useNotices } from '../lib/notices'
import type { AppClient } from '../lib/supabase'
import { getDeviceTimezone } from '../lib/timezone'
import { ConflictError, NotFoundError, SAVE_FAILED } from './errors'
import { saveFormMutation, type Fields, type FormSave, type ItemWithDetails } from './items'
import {
  editOccurrenceMutation,
  type OccurrenceSave,
  type SavedOccurrence,
  type Scope,
} from './occurrences'
import { MOVE_KEY } from './pendingSaves'
import { followReplacements } from './replacedOccurrences'
import { getAllDayAlertTime, type Settings } from './settings'

/** One after the other, so that the next one starts from what the last one saved. */
const MOVE_SCOPE = { id: 'move-item' }

/** Asks which occurrences a drag means. Null puts the dragged one back. */
export type AskMoveScope = () => Promise<Scope | null>

type OccurrenceMove = Omit<OccurrenceSave, 'scope'> & { scope: Promise<Scope | null> }
type Move = FormSave | OccurrenceMove

const isOccurrenceMove = (move: Move): move is OccurrenceMove => 'newId' in move
const isItemMove = (move: Move): move is FormSave => !isOccurrenceMove(move)

/**
 * Saves an item that was dragged in the calendar. useMovedItems() shows it at its new place at once, and
 * no longer when it fails. The cache holds what the server has.
 */
export function moveItemMutation(client: AppClient) {
  const { mutationFn, onSuccess, onSettled } = saveFormMutation(client)
  return mutationOptions({
    mutationFn,
    onSuccess,
    onSettled,
    mutationKey: MOVE_KEY,
    scope: MOVE_SCOPE,
  })
}

/** The same for one occurrence of a series. It is on its way from the drop on, also during the question. */
export function moveOccurrenceMutation(client: AppClient) {
  const { mutationFn, onSuccess, onSettled } = editOccurrenceMutation(client)
  return mutationOptions<SavedOccurrence | null, Error, OccurrenceMove>({
    async mutationFn({ scope: answer, ...move }, context) {
      const scope = await answer
      return scope && mutationFn ? mutationFn({ ...move, scope }, context) : null
    },
    async onSuccess(saved, { scope: answer, ...move }, result, context) {
      const scope = await answer
      if (saved && scope) await onSuccess?.(saved, { ...move, scope }, result, context)
    },
    async onSettled(saved, error, { scope: answer, ...move }, result, context) {
      const scope = await answer
      if (scope) await onSettled?.(saved ?? undefined, error, { ...move, scope }, result, context)
    },
    mutationKey: MOVE_KEY,
    scope: MOVE_SCOPE,
  })
}

/** All fields of an item with another schedule. Its alerts only change with all-day. */
export function getMovedFields(
  item: ItemWithDetails,
  schedule: ScheduleColumns,
  allDayAlertTime: string,
): Fields {
  const { category_id, title, notes, location, url, course, priority, rrule } = item
  const alerts =
    schedule.all_day === item.all_day
      ? item.reminders
      : convertAlerts(item.reminders, schedule.all_day, allDayAlertTime)
  return {
    category_id,
    title,
    notes,
    location,
    url,
    course,
    priority,
    rrule,
    ...schedule,
    reminders: alerts.map(({ type, minutes_before, days_before, at_time, remind_at }) => ({
      type,
      minutes_before,
      days_before,
      at_time,
      remind_at,
    })),
  }
}

/**
 * The items with a stand-in for an occurrence that was dragged, which is not stored yet. The other
 * occurrences stay as they are until the answer, whatever the scope is.
 */
export function withMovedOccurrence(
  items: readonly ItemWithDetails[],
  { item: { id }, key, newId, fields }: Pick<OccurrenceMove, 'item' | 'key' | 'newId' | 'fields'>,
): ItemWithDetails[] {
  const single = { id: newId, key: SINGLE_KEY }
  // The answer is here already, although the mutation has not ended.
  const isSaved =
    followReplacements(single).id !== newId || items.some((other) => other.id === newId)
  if (isSaved) return [...items]
  return items.flatMap((item) => {
    if (item.id !== id) return [item]
    const others = item.states.filter(({ occurrence_key }) => occurrence_key !== key)
    const completed_at =
      item.states.find(({ occurrence_key }) => occurrence_key === key)?.completed_at ?? null
    return [
      {
        ...item,
        states: [...others, { occurrence_key: key, completed_at, is_cancelled: true }],
      },
      {
        ...item,
        ...fields,
        id: newId,
        rrule: null,
        rev: 0,
        states:
          completed_at === null
            ? []
            : [{ occurrence_key: SINGLE_KEY, completed_at, is_cancelled: false }],
      },
    ]
  })
}

/** The items with the moves on their way. Of several for the same item, the last one counts. */
export function useMovedItems(items: ItemWithDetails[] | undefined) {
  const moves = useMutationState({
    filters: { mutationKey: MOVE_KEY, status: 'pending' },
    select: ({ state }) => state.variables as Move,
  })
  return useMemo(() => {
    if (!items || moves.length === 0) return items
    const latest = new Map(
      moves.filter(isItemMove).map(({ item, fields }) => [item.id, fields]),
    )
    const moved = items.map((item) => {
      const fields = latest.get(item.id)
      if (!fields) return item
      const { all_day, start_at, end_at, start_date, end_date, reminders } = fields
      return {
        ...item,
        all_day,
        start_at,
        end_at,
        start_date,
        end_date,
        reminders,
      }
    })
    // An occurrence that is dragged again during the first moment has two for a short time.
    const last = new Map(
      moves.filter(isOccurrenceMove).map((move) => [`${move.item.id} ${move.key}`, move]),
    )
    return [...last.values()].reduce(withMovedOccurrence, moved)
  }, [items, moves])
}

/** Closing the window asks while a move is on its way, because the ones that wait would be lost. */
export function useMoveGuard() {
  const isWaiting =
    useMutationState({ filters: { mutationKey: MOVE_KEY, status: 'pending' } }).length > 0
  useEffect(() => {
    if (!isWaiting) return
    const handleUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', handleUnload)
    return () => {
      window.removeEventListener('beforeunload', handleUnload)
    }
  }, [isWaiting])
}

/** Of an occurrence, also the item that is going to take it over. */
const moves = (move: Move, itemId: string) =>
  move.item.id === itemId || (isOccurrenceMove(move) && move.newId === itemId)

const isMoving = (client: QueryClient, itemId: string) =>
  client
    .getMutationCache()
    .findAll({ mutationKey: MOVE_KEY, status: 'pending' })
    .some(({ state }) => moves(state.variables as Move, itemId))

/**
 * Whether a move of the item is on its way. Editing starts after it, or the form would hold the old
 * time and take the move back.
 */
export function useIsMoving(itemId: string | undefined): boolean {
  return useMutationState({
    filters: { mutationKey: MOVE_KEY, status: 'pending' },
    select: ({ state }) => state.variables as Move,
  }).some((move) => itemId !== undefined && moves(move, itemId))
}

/** Ends when no move of the item is on its way any more, whether it was saved or not. */
export function waitForMoves(client: QueryClient, itemId: string): Promise<void> {
  if (!isMoving(client, itemId)) return Promise.resolve()
  return new Promise((resolve) => {
    const unsubscribe = client.getMutationCache().subscribe(() => {
      if (isMoving(client, itemId)) return
      unsubscribe()
      resolve()
    })
  })
}

const describe = (error: unknown) => {
  if (error instanceof ConflictError) {
    return {
      ...SAVE_FAILED,
      text: 'This item was changed on another device, so it was not moved.',
    }
  }
  if (error instanceof NotFoundError) {
    return { ...SAVE_FAILED, text: 'This item was changed or deleted on another device.' }
  }
  return SAVE_FAILED
}

/**
 * Moves an item, given as the calendar shows it. A failure is told to the user. It ends when the items on
 * the screen have the answer.
 */
export function useMoveItem(client: AppClient, settings: Settings | null | undefined) {
  const queryClient = useQueryClient()
  const notices = useNotices()
  const { mutateAsync } = useMutation(moveItemMutation(client))
  /** The one that was saved last. The calendar can still have the item from before it. */
  const lastSaved = useRef<FormSave>(null)
  return async (item: ItemWithDetails, schedule: ScheduleColumns) => {
    const pending = queryClient
      .getMutationCache()
      .findAll({ mutationKey: MOVE_KEY, status: 'pending' })
      .map(({ state }) => state.variables as Move)
      .filter(isItemMove)
      .filter((move) => move.item.id === item.id)
    const saved = lastSaved.current
    const isFromBefore =
      saved?.item.id === item.id && 'rev' in saved.item && saved.item.rev === item.rev
    const earlier = pending.length === 0 && isFromBefore ? [saved] : pending
    const last = earlier.at(-1)?.fields
    // Its alerts have changed with all-day.
    const placed = last ? { ...item, all_day: last.all_day, reminders: last.reminders } : item
    const move: FormSave = {
      // What the calendar shows can include moves that are not saved yet. The item from before them
      // is the one to compare with, so that a change by another device is still noticed.
      item: earlier[0]?.item ?? item,
      fields: getMovedFields(placed, schedule, getAllDayAlertTime(settings)),
      tried: earlier.flatMap(({ tried, fields }) => [...tried, fields]),
    }
    try {
      await mutateAsync(move)
      lastSaved.current = move
    } catch (error) {
      notices.show(describe(error))
    }
    await waitForScreen()
  }
}

/**
 * The queries and mutations tell about their changes in timers, which come after their promises. This is one
 * more of them, so it is the last.
 */
const waitForScreen = () =>
  new Promise<void>((resolve) => {
    notifyManager.schedule(resolve)
  })

/** The same for one occurrence of a series. For all future, its rule moves too. */
export function useMoveOccurrence(client: AppClient, settings: Settings | null | undefined) {
  const notices = useNotices()
  const { mutateAsync } = useMutation(moveOccurrenceMutation(client))
  return async (
    item: ItemWithDetails,
    key: string,
    schedule: ScheduleColumns,
    askScope: AskMoveScope,
  ) => {
    const [occurrence] = isLocalDate(key)
      ? getOccurrencesByDate(item, item.states, key, key)
      : []
    if (item.rrule === null || !occurrence) return
    try {
      await mutateAsync({
        item,
        key,
        newId: crypto.randomUUID(),
        fields: {
          ...getMovedFields(item, schedule, getAllDayAlertTime(settings)),
          rrule: moveRepeatRule(
            getOccurrenceItem(item, occurrence),
            schedule,
            getDeviceTimezone(),
          ),
        },
        scope: askScope(),
        tried: [],
      })
    } catch (error) {
      notices.show(describe(error))
    }
    await waitForScreen()
  }
}
