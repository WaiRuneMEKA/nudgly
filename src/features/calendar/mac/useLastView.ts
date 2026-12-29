import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { VIEWS, type View } from '../../../../shared/calendarViews'
import type { LocalDate } from '../../../../shared/localTime'
import { KEY_BELOW } from '../../../app/layers'
import { readChoice, storeChoice } from '../../../lib/useStoredChoice'
import { readPathView } from '../paths'

const KEY = 'nudgly-mac-view'

/** What "/" showed at each place in the history, so that going back shows the same again. */
const shownAt = new Map<string, View>()

/** The one that was open last in any window */
const readStoredView = () => readChoice(KEY, VIEWS, 'month')

/** In this window. Undefined before the calendar has shown */
let lastView: View | undefined
/**
 * The view for the way from Tasks to the calendar. After a reload, the page below still knows it. What
 * another window shows counts only when this one knows nothing.
 */
export const getLastView = (below: string | undefined): View =>
  lastView ?? readPathView(below) ?? readStoredView()

/** Null for today, which changes at midnight, and undefined before the calendar has shown any day */
let lastDay: LocalDate | null | undefined
export function rememberDay(date: LocalDate, today: LocalDate) {
  lastDay = date === today ? null : date
}
export const getLastDay = () => lastDay

/** The days of places in the history that were left before their address had followed a scrolled month */
const leftAt = new Map<string, LocalDate>()
export function rememberLeftDay(key: string, date: LocalDate | null) {
  if (date === null || key === KEY_BELOW) leftAt.delete(key)
  else leftAt.set(key, date)
}
export const getLeftDay = (key: string) => leftAt.get(key)

/** The view in the address. "/" has none, and shows the one that was open last on this device. */
export function useLastView(addressView: View | undefined): View {
  const { key } = useLocation()
  const view = addressView ?? shownAt.get(key) ?? readStoredView()
  useEffect(() => {
    lastView = view
    if (addressView) storeChoice(KEY, addressView)
    // Not for the calendar below an item that was opened by its address. It has no place of its own.
    else if (key !== KEY_BELOW) shownAt.set(key, view)
  }, [addressView, key, view])
  return view
}
