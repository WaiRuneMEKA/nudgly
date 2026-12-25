import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNotices } from '../lib/notices'
import { useAppClient } from './client'
import { ConflictError, NotFoundError } from './errors'
import { waitForMoves } from './itemMoves'
import { setItemDeletedMutation, type ItemWithDetails } from './items'

/**
 * Moves an item to the trash and offers Undo. It has to be the version that the user has seen. A failure
 * is told to the user, and gives false.
 */
export function useDeleteItem(): (
  item: ItemWithDetails,
  onConflict?: () => void,
) => Promise<boolean> {
  const queryClient = useQueryClient()
  const notices = useNotices()
  const { mutateAsync: setDeleted } = useMutation(setItemDeletedMutation(useAppClient()))
  return async (item, onConflict) => {
    const { kind } = item
    try {
      await waitForMoves(queryClient, item.id)
      const deleted = await setDeleted({ item, deleted: true })
      const undo = async () => {
        try {
          await setDeleted({ item: deleted, deleted: false })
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
      if (error instanceof ConflictError) {
        text = `The ${kind} was changed on another device. Look at it before you delete it.`
        onConflict?.()
      } else if (error instanceof NotFoundError) text = `The ${kind} was already deleted.`
      notices.show({ text, action: { label: 'OK' } })
      return false
    }
  }
}
