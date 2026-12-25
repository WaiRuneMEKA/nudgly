import {
  mutationOptions,
  notifyManager,
  useMutation,
  useMutationState,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { convertAlerts } from '../../shared/alertChoices'
import type { ScheduleColumns } from '../../shared/schedule'
import { useNotices } from '../lib/notices'
import type { AppClient } from '../lib/supabase'
import { ConflictError, NotFoundError, SAVE_FAILED } from './errors'
import { saveFormMutation, type Fields, type FormSave, type ItemWithDetails } from './items'
import { getAllDayAlertTime, type Settings } from './settings'

const MOVE_KEY = ['move-item']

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
    // One after the other, so that the next one starts from what the last one saved.
    scope: { id: 'move-item' },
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

/** The items with the moves on their way. Of several for the same item, the last one counts. */
export function useMovedItems(items: ItemWithDetails[] | undefined) {
  const moves = useMutationState({
    filters: { mutationKey: MOVE_KEY, status: 'pending' },
    select: ({ state }) => state.variables as FormSave,
  })
  return useMemo(() => {
    if (!items || moves.length === 0) return items
    const latest = new Map(moves.map(({ item, fields }) => [item.id, fields]))
    return items.map((item) => {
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

const isMoving = (client: QueryClient, itemId: string) =>
  client
    .getMutationCache()
    .findAll({ mutationKey: MOVE_KEY, status: 'pending' })
    .some(({ state }) => (state.variables as FormSave).item.id === itemId)

/**
 * Whether a move of the item is on its way. Editing starts after it, or the form would hold the old
 * time and take the move back.
 */
export function useIsMoving(itemId: string | undefined): boolean {
  return useMutationState({
    filters: { mutationKey: MOVE_KEY, status: 'pending' },
    select: ({ state }) => (state.variables as FormSave).item.id,
  }).some((id) => id === itemId)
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
    return { ...SAVE_FAILED, text: 'This item was deleted on another device.' }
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
  return async (item: ItemWithDetails, schedule: ScheduleColumns) => {
    const pending = queryClient
      .getMutationCache()
      .findAll({ mutationKey: MOVE_KEY, status: 'pending' })
      .map(({ state }) => state.variables as FormSave)
      .filter((move) => move.item.id === item.id)
    try {
      await mutateAsync({
        // What the calendar shows can include moves that are not saved yet. The item from before them
        // is the one to compare with, so that a change by another device is still noticed.
        item: pending[0]?.item ?? item,
        fields: getMovedFields(item, schedule, getAllDayAlertTime(settings)),
        tried: pending.flatMap(({ tried, fields }) => [...tried, fields]),
      })
    } catch (error) {
      notices.show(describe(error))
    }
    // The queries and mutations tell about their changes in timers, which come after this promise. This is
    // one more of them, so it is the last.
    await new Promise<void>((resolve) => {
      notifyManager.schedule(resolve)
    })
  }
}
