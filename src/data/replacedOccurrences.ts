import { useState } from 'react'
import { addDays, countDays, isLocalDate } from '../../shared/localTime'
import { getFirstOccurrence, getOccurrencesByDate, SINGLE_KEY } from '../../shared/recurrence'
import type { ItemWithDetails } from './items'

/** Where an occurrence is: the item and its key there, which is "single" without repeats. */
export interface OccurrenceAddress {
  id: string
  key: string
}

/**
 * Editing an occurrence can give it another item, another date or both. What was replaced here is
 * remembered in its order until the session ends, for pages that still have the old address.
 */
let replacements: readonly Replacement[] = []

interface Replacement {
  /** All addresses that it has had */
  from: readonly OccurrenceAddress[]
  to: OccurrenceAddress
  later: Later
}

/**
 * What became of all later occurrences of the series: nothing, they have moved by the same number of days, or
 * only the server knows it, as after a change of the weekdays.
 */
export type Later = 'unchanged' | 'moved' | 'unknown'

/** Where nothing is, for an occurrence that nobody can find any more */
const UNKNOWN: OccurrenceAddress = { id: 'unknown', key: 'unknown' }
export const isUnknown = ({ id }: OccurrenceAddress) => id === UNKNOWN.id

const isSame = (a: OccurrenceAddress, b: OccurrenceAddress) => a.id === b.id && a.key === b.key

/**
 * Call it in the same step in which the changed items come into the cache. They render the pages again,
 * so nobody is told about it. An earlier try to save it can have put it somewhere before.
 */
export function rememberReplacement(
  from: OccurrenceAddress,
  to: OccurrenceAddress,
  later: Later = 'unchanged',
  before: OccurrenceAddress = from,
) {
  if (isSame(from, to) && isSame(before, to) && later !== 'unknown') return
  replacements = [...replacements, { from: [from, before], to, later }]
}

/** Replaces nothing, but tells what was kept before from what is kept after. Returns the new number. */
export function markMoment(): number {
  replacements = [...replacements, { from: [], to: UNKNOWN, later: 'unchanged' }]
  return replacements.length
}

export function forgetReplacements() {
  replacements = []
}

export const countReplacements = () => replacements.length

function follow(address: OccurrenceAddress, { from, to, later }: Replacement) {
  if (from.some((old) => isSame(address, old))) return to
  if (later === 'unchanged') return address
  for (const { id, key } of from) {
    const isLater =
      address.id === id && address.key > key && isLocalDate(address.key) && isLocalDate(key)
    if (!isLater) continue
    return later === 'moved' && isLocalDate(to.key)
      ? { id: to.id, key: addDays(address.key, countDays(key, to.key)) }
      : UNKNOWN
  }
  return address
}

/**
 * Where the occurrence is now that had this address before the given number of replacements. It can be
 * unknown, and its series can end before that date.
 */
export const followReplacements = (address: OccurrenceAddress, since = 0): OccurrenceAddress =>
  replacements.slice(since).reduce(follow, address)

/** Whether the item is there and has this occurrence. "single" is the first one that a series has left. */
export function hasOccurrence(item: ItemWithDetails, key: string): boolean {
  if (item.deleted_at !== null) return false
  if (item.rrule === null) return true
  if (key === SINGLE_KEY) return getFirstOccurrence(item, item.states) !== undefined
  return isLocalDate(key) && getOccurrencesByDate(item, item.states, key, key).length > 0
}

/**
 * The address of what a page shows. It goes on to the new one when the occurrence is replaced while the
 * page is open. A page that opens later does so only when nothing is at the old address any more, because
 * another occurrence can have moved there. That is decided once, when the occurrence is found, or a page whose
 * occurrence is deleted would go on to another one. Until then, the list can still be an old one.
 */
export function useCurrentOccurrence(
  items: readonly ItemWithDetails[] | undefined,
  id: string,
  key = SINGLE_KEY,
): OccurrenceAddress {
  const given = { id, key }
  const [opened, setOpened] = useState({ given, start: given, count: replacements.length, isFound: false })
  let current = opened
  if (!isSame(current.given, given)) {
    current = { given, start: given, count: replacements.length, isFound: false }
  }
  let address = followReplacements(current.start, current.count)
  if (items && !current.isFound) {
    const isThere = (at: OccurrenceAddress) =>
      items.some((item) => item.id === at.id && hasOccurrence(item, at.key))
    if (isSame(address, given) && !isThere(given)) address = followReplacements(given)
    if (isThere(address)) {
      current = { given, start: address, count: replacements.length, isFound: true }
    }
  }
  if (current !== opened) setOpened(current)
  return address
}
