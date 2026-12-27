import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { VIEWS, type View } from '../../../../shared/calendarViews'
import type { LocalDate } from '../../../../shared/localTime'
import { KEY_BELOW } from '../../../app/layers'
import { readChoice, storeChoice } from '../../../lib/useStoredChoice'

const KEY = 'nudgly-mac-view'

/** What "/" showed at each place in the history, so that going back shows the same again. */
const shownAt = new Map<string, View>()

/** The view that Tasks goes back to */
export const readLastView = () => readChoice(KEY, VIEWS, 'month')

/** Null for today, which changes at midnight, and undefined before the calendar has shown any day */
let lastDay: LocalDate | null | undefined
export function rememberDay(date: LocalDate, today: LocalDate) {
  lastDay = date === today ? null : date
}
export const getLastDay = () => lastDay

/** The view in the address. "/" has none, and shows the one that was open last on this device. */
export function useLastView(addressView: View | undefined): View {
  const { key } = useLocation()
  const view = addressView ?? shownAt.get(key) ?? readLastView()
  useEffect(() => {
    if (addressView) storeChoice(KEY, addressView)
    // Not for the calendar below an item that was opened by its address. It has no place of its own.
    else if (key !== KEY_BELOW) shownAt.set(key, view)
  }, [addressView, key, view])
  return view
}
