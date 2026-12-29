import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNotices, type Notice } from '../lib/notices'
import { useAppClient } from './client'
import { ConflictError, NotFoundError } from './errors'
import { waitForMoves } from './itemMoves'
import { setItemDeletedMutation, type ItemWithDetails } from './items'
import {
  deleteOccurrenceMutation,
  restoreOccurrenceMutation,
  type Scope,
} from './occurrences'

/** Deletes something of an item and offers Undo. A failure is told to the user, and gives false. */
function useDeletion() {
  const queryClient = useQueryClient()
  const notices = useNotices()
  const run = async <Deleted>(
    item: ItemWithDetails,
    remove: () => Promise<Deleted>,
    restore: (deleted: Deleted) => Promise<unknown>,
    onConflict?: () => void,
  ): Promise<boolean> => {
    const { id, kind } = item
    try {
      await waitForMoves(queryClient, id)
      const deleted = await remove()
      const undo = async () => {
        try {
          await restore(deleted)
        } catch {
          notices.show({
            text: `The ${kind} could not be restored.`,
            action: { label: 'Retry', onPress: () => void undo() },
          })
        }
      }
      notices.show({
        text: 'Deleted',
        action: { label: 'Undo', onPress: () => void undo() },
        lastsMs: 10_000,
      })
      return true
    } catch (error) {
      let text = `The ${kind} could not be deleted.`
      // It can be gone from the screen all the same, and only a new try gives Undo then.
      let action: Notice['action'] = {
        label: 'Retry',
        onPress: () => void run(item, remove, restore, onConflict),
      }
      if (error instanceof ConflictError) {
        text = `The ${kind} was changed on another device. Look at it before you delete it.`
        action = { label: 'OK' }
        onConflict?.()
      } else if (error instanceof NotFoundError) {
        text = `The ${kind} was changed or deleted on another device.`
        action = { label: 'OK' }
      }
      notices.show({ text, action })
      return false
    }
  }
  return run
}

/**
 * Moves an item to the trash and offers Undo. It has to be the version that the user has seen. A failure
 * is told to the user, and gives false.
 */
export function useDeleteItem(): (
  item: ItemWithDetails,
  onConflict?: () => void,
) => Promise<boolean> {
  const run = useDeletion()
  const { mutateAsync: setDeleted } = useMutation(setItemDeletedMutation(useAppClient()))
  return (item, onConflict) =>
    run(
      item,
      () => setDeleted({ item, deleted: true }),
      (deleted) => setDeleted({ item: deleted, deleted: false }),
      onConflict,
    )
}

/** The same for one occurrence of a series, or for that one and all later ones. */
export function useDeleteOccurrence(): (
  item: ItemWithDetails,
  key: string,
  scope: Scope,
  onConflict?: () => void,
) => Promise<boolean> {
  const run = useDeletion()
  const client = useAppClient()
  const { mutateAsync: remove } = useMutation(deleteOccurrenceMutation(client))
  const { mutateAsync: restore } = useMutation(restoreOccurrenceMutation(client))
  return (item, key, scope, onConflict) =>
    run(item, () => remove({ item, key, scope }), restore, onConflict)
}
