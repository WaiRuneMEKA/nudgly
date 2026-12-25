import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { VIEWS, type View } from '../../../../shared/calendarViews'
import { KEY_BELOW } from '../../../app/layers'
import { readChoice, storeChoice } from '../../../lib/useStoredChoice'

const KEY = 'nudgly-mac-view'

/** What "/" showed at each place in the history, so that going back shows the same again. */
const shownAt = new Map<string, View>()

/** The view in the address. "/" has none, and shows the one that was open last on this device. */
export function useLastView(addressView: View | undefined): View {
  const { key } = useLocation()
  const view = addressView ?? shownAt.get(key) ?? readChoice(KEY, VIEWS, 'month')
  useEffect(() => {
    if (addressView) storeChoice(KEY, addressView)
    // Not for the calendar below an item that was opened by its address. It has no place of its own.
    else if (key !== KEY_BELOW) shownAt.set(key, view)
  }, [addressView, key, view])
  return view
}
