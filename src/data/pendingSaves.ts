import type { MutationKey, QueryClient } from '@tanstack/react-query'
import { isLost, NotFoundError } from './errors'
import { countReplacements, markMoment } from './replacedOccurrences'

/** Of dragged items */
export const MOVE_KEY = ['move-item']
/** Of forms */
export const SAVE_KEY = ['save-item']

/** Both hold the item, and an occurrence the id of the item that is going to take it over. */
interface Save {
  item: { id: string }
  newId?: string
}

const isOf = ({ item, newId }: Save, itemId: string) => item.id === itemId || newId === itemId

/**
 * Saves whose answer was lost, or whose items could not be read after it. Until a list is there that was read
 * later, the screen shows the occurrences of the item where they may not be any more. Start and end are
 * numbers of replacements, like every moment that is kept.
 */
let lostSaves: readonly { save: Save; start: number; end: number }[] = []
export function forgetLostSaves() {
  lostSaves = []
}

/**
 * For a save that has arrived, but nobody could read what it has made of the item. Call it after
 * rememberReplacement(), which is enough for the taps from before that.
 */
export function rememberUnreadSave(save: Save) {
  lostSaves = [...lostSaves, { save, start: countReplacements(), end: Infinity }]
}

/**
 * For a save that went on from an earlier try whose answer was lost. The list can have shown that try already,
 * so nobody knows which occurrence a tap from before now has meant. Call it after rememberReplacement().
 */
export function rememberContinuedSave(save: Save) {
  lostSaves = [...lostSaves, { save, start: 0, end: countReplacements() }]
}

/** For every failed mutation, before the list is read again */
export function rememberLostSave(error: unknown, key: MutationKey | undefined, variables: unknown) {
  if ((key !== MOVE_KEY && key !== SAVE_KEY) || !isLost(error)) return
  lostSaves = [...lostSaves, { save: variables as Save, start: 0, end: Infinity }]
}

/** Call it before the list is read, and what it returns when the list is there. */
export function startReading() {
  const known = lostSaves.filter(({ end }) => end === Infinity)
  return () => {
    if (known.length === 0) return
    const end = markMoment()
    lostSaves = lostSaves.map((lost) => (known.includes(lost) ? { ...lost, end } : lost))
  }
}

/** Waits until none of the saves on their way is one of these. */
async function waitWhileSaving(client: QueryClient, isConcerned: (save: Save) => boolean) {
  const cache = client.getMutationCache()
  const isSaving = () =>
    [MOVE_KEY, SAVE_KEY]
      .flatMap((mutationKey) => cache.findAll({ mutationKey, status: 'pending' }))
      .some(({ state }) => isConcerned(state.variables as Save))
  if (!isSaving()) return false
  await new Promise<void>((resolve) => {
    const unsubscribe = cache.subscribe(() => {
      if (isSaving()) return
      unsubscribe()
      resolve()
    })
  })
  return true
}

/**
 * For a list that was just read: whether it had to wait for a save that it may contain already, and is old now.
 * Shown before the answer to that save, it would be taken for the list from before, and a tap on it would move
 * along with the save a second time.
 */
export const waitForSavesIn = (client: QueryClient, isChanged: (itemId: string) => boolean) =>
  waitWhileSaving(
    client,
    ({ item, newId }) => isChanged(item.id) || (newId !== undefined && isChanged(newId)),
  )

/**
 * Waits until nothing that was dragged or typed is being saved for the item. Its occurrences can have other
 * dates after that, which replacedOccurrences.ts knows. For a tap on a list from before the answer to a save
 * was lost, nobody knows them, and that is a NotFoundError.
 */
export async function waitForSaves(
  client: QueryClient,
  itemId: string,
  since = countReplacements(),
): Promise<void> {
  await waitWhileSaving(client, (save) => isOf(save, itemId))
  if (lostSaves.some(({ save, start, end }) => start <= since && since < end && isOf(save, itemId))) {
    throw new NotFoundError('')
  }
}
