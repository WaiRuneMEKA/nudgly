import { createContext, useEffect, useSyncExternalStore } from 'react'
import { useCalendarData } from '../../../data/calendarData'

/** The calendar whose items stand out while the others are faded, or null for none */
export const ChosenCalendar = createContext<string | null>(null)

/** Kept between the views and Tasks, but not when the app starts again. */
let chosenId: string | null = null
const listeners = new Set<() => void>()

function choose(id: string | null) {
  if (id === chosenId) return
  chosenId = id
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The calendar that was clicked in the sidebar. One that is gone is forgotten. */
export function useChosenCalendar() {
  const { categories } = useCalendarData()
  const id = useSyncExternalStore(subscribe, () => chosenId)
  const chosen = categories.find((other) => other.id === id && other.archived_at === null)
  const isGone = id !== null && !chosen
  useEffect(() => {
    if (isGone) choose(null)
  }, [isGone])
  return { chosen, choose }
}
