import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { matchPath, useLocation, useNavigate, type Location } from 'react-router'
import { chooseDueAlert, getDueAlerts, isTooOld, type DueAlert } from '../../../shared/dueAlerts'
import { SINGLE_KEY } from '../../../shared/recurrence'
import { getGuessOptions, getLayers } from '../../app/layers'
import { useLayout } from '../../app/useLayout'
import { useCalendarData } from '../../data/calendarData'
import { useAppClient } from '../../data/client'
import { reloadItems, type ItemWithDetails } from '../../data/items'
import {
  countReplacements,
  followReplacements,
  type OccurrenceAddress,
} from '../../data/replacedOccurrences'
import { getHistoryKey } from '../../lib/browserTransition'
import type { NotificationClicks } from '../../lib/notificationClicks'
import { useNotices, type Notice } from '../../lib/notices'
import { useHasUnfinished } from '../../lib/unfinished'
import { withTimeout } from '../../lib/withTimeout'
import { getItemPath } from '../calendar/paths'
import { findOccurrence } from '../items/occurrence'
import type { PushDevice } from './pushDevice'

const NOTICE_MS = 8000
const INPUTS = ['pointerdown', 'keydown'] as const
/** After that, the items that are known already have to do. */
const RELOAD_MS = 1000

interface OpenItem {
  item: ItemWithDetails
  key: string | undefined
}

/** What the page or the form at the top shows. */
function getOpenItem(location: Location, items: readonly ItemWithDetails[]): OpenItem | null {
  const match =
    matchPath('/items/:id', location.pathname) ?? matchPath('/items/:id/edit', location.pathname)
  const item = match && items.find(({ id }) => id === match.params.id)
  if (!item) return null
  if (item.rrule === null) return { item, key: SINGLE_KEY }
  const key = new URLSearchParams(location.search).get('occurrence') ?? SINGLE_KEY
  return { item, key: findOccurrence(item, key)?.key }
}

function isOpen(location: Location, item: ItemWithDetails, key: string): boolean {
  return getOpenItem(location, [item])?.key === key
}

/** The last time that the app went to the background */
interface Leave {
  at: Date
  clicks: number
}

interface Props {
  push: PushDevice
  notificationClicks: NotificationClicks | undefined
}

/**
 * Opens the item of a notification when the app comes back. On iOS, a tap on a notification only brings an
 * installed app to the front as it was and does not say so, so this looks for an alert that was due
 * meanwhile. While something is unfinished, a message offers the item after that instead. It also does when
 * the user has started to do something before the answer was there.
 */
export function AlertOnReturn({ push, notificationClicks }: Props) {
  const location = useLocation()
  const layout = useLayout()
  const navigate = useNavigate()
  const { allItems } = useCalendarData()
  const client = useAppClient()
  const queryClient = useQueryClient()
  const notices = useNotices()
  const notice = useSyncExternalStore(notices.subscribe, notices.get)
  const hasUnfinished = useHasUnfinished()
  // On a Mac, and so on a large iPad, an open item is a form.
  const isBusy = hasUnfinished || getLayers(location, layout).at(-1)?.kind !== 'page'

  /** What waits until nothing is unfinished any more */
  const waiting = useRef<{ alert: DueAlert; since: number; clicks: number } | null>(null)
  const offered = useRef<{ address: OccurrenceAddress; notice: Notice } | null>(null)
  /** Of the alerts whose item was opened since, in whatever way */
  const [openedTags] = useState(() => new Set<string>())

  const countClicks = () => notificationClicks?.count() ?? 0
  // Nothing opens while the page of the address is not drawn yet.
  const isDrawn = () => getHistoryKey() === location.key

  const offer = () => {
    const found = waiting.current
    // There is one message at a time, and another one can have an Undo.
    if (!found || isBusy || notice !== null || !isDrawn()) return
    waiting.current = null
    if (countClicks() !== found.clicks || isTooOld(found.alert, new Date())) return
    const address = followReplacements(found.alert, found.since)
    const item = allItems.find(({ id }) => id === address.id)
    if (!item || isOpen(location, item, address.key)) return
    // It can be deleted or completed by now.
    if (findOccurrence(item, address.key)?.completedAt !== null) return
    const next: Notice = {
      text: item.title,
      action: { label: 'Open', to: getItemPath(address.id, address.key) },
      lastsMs: NOTICE_MS,
    }
    offered.current = { address, notice: next }
    notices.show(next)
  }
  const open = (alert: DueAlert, isUsed: boolean) => {
    const { id, key } = alert
    const item = allItems.find((other) => other.id === id)
    if (!item || isOpen(location, item, key)) return
    if (isUsed || isBusy || !isDrawn()) {
      waiting.current = { alert, since: countReplacements(), clicks: countClicks() }
      offer()
    } else void navigate(getItemPath(id, key), getGuessOptions(location))
  }
  const reload = () => reloadItems(client, queryClient)
  const latest = useRef({ allItems, countClicks, offer, open, reload })
  useLayoutEffect(() => {
    latest.current = { allItems, countClicks, offer, open, reload }
  })

  useEffect(() => {
    /** Stays until it is decided what to open, also when the app is hidden again before that. */
    let left: Leave | null = null
    let count = 0
    /** A page that opens under a finger or between two letters would get what was meant for the one before. */
    let inputs = 0
    const handleInput = () => {
      inputs += 1
    }
    const findAlert = async ({ at }: Leave) => {
      const now = new Date()
      const getAlerts = () => getDueAlerts(latest.current.allItems, at, now)
      if (getAlerts().length === 0) return undefined
      // What opens from now on does not make an earlier alert the one that was tapped.
      const openedBefore = new Set(openedTags)
      // Another device can have completed or deleted the item meanwhile.
      const reloading = withTimeout(latest.current.reload(), RELOAD_MS).catch(() => undefined)
      const [hidesTaps, shownTags] = await Promise.all([
        push.hidesTaps(),
        push.getShownTags(),
        reloading,
      ])
      return hidesTaps ? chooseDueAlert(getAlerts(), openedBefore, shownTags) : undefined
    }
    const handleReturn = async (since: Leave) => {
      const current = ++count
      const historyKey = getHistoryKey()
      const inputsBefore = inputs
      const alert = await findAlert(since)
      // Hidden again
      if (current !== count) return
      left = null
      // The user has opened it already, or the service worker has said what was tapped.
      if (!alert || openedTags.has(alert.tag)) return
      if (latest.current.countClicks() !== since.clicks) return
      openedTags.add(alert.tag)
      latest.current.open(alert, inputs !== inputsBefore || getHistoryKey() !== historyKey)
    }
    const handleChange = () => {
      if (document.visibilityState === 'hidden') {
        count += 1
        // With another count, the service worker has said what was tapped, so that return is decided.
        const clicks = latest.current.countClicks()
        if (left?.clicks !== clicks) left = { at: new Date(), clicks }
      } else if (left) void handleReturn(left)
    }
    document.addEventListener('visibilitychange', handleChange)
    for (const type of INPUTS) window.addEventListener(type, handleInput, true)
    return () => {
      count += 1
      document.removeEventListener('visibilitychange', handleChange)
      for (const type of INPUTS) window.removeEventListener(type, handleInput, true)
    }
  }, [push, openedTags])

  useEffect(() => {
    latest.current.offer()
  }, [location, isBusy, notice, allItems])

  // Whoever has seen the item after its alert does not need it again. It can be due while the item is open.
  useEffect(() => {
    const shown = getOpenItem(location, allItems)
    if (!shown) return
    const remember = () => {
      // Drawn while the app is hidden, nobody has seen it yet. The return would take an earlier alert then.
      if (document.visibilityState === 'hidden') return
      for (const { key, tag } of getDueAlerts([shown.item], new Date(0), new Date())) {
        if (key === shown.key) openedTags.add(tag)
      }
    }
    remember()
    return remember
  }, [location, allItems, openedTags])

  // The item can open in another way, and the message would open it twice.
  useEffect(() => {
    if (notice === null || notice !== offered.current?.notice) return
    const { id, key } = offered.current.address
    const item = allItems.find((other) => other.id === id)
    if (item && isOpen(location, item, key)) notices.dismiss()
  }, [location, notice, allItems, notices])

  return null
}
