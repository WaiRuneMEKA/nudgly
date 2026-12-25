import { createContext, useContext, useSyncExternalStore } from 'react'
import type { AppUpdater } from './appUpdater'

/** Undefined where no service worker looks after the app */
export const UpdaterContext = createContext<AppUpdater | undefined>(undefined)

const subscribeToNothing = () => () => undefined

/** What starts the new version of the app, or null when none is waiting. */
export function useWaitingUpdate(): (() => void) | null {
  const updater = useContext(UpdaterContext)
  const isWaiting = useSyncExternalStore(
    updater?.subscribe ?? subscribeToNothing,
    () => updater?.isUpdatePending() ?? false,
  )
  return updater && isWaiting ? updater.applyUpdate : null
}
