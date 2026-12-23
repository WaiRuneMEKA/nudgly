import { useSyncExternalStore } from 'react'
import type { AppUpdater } from '../lib/appUpdater'

export function UpdateBar({ updater }: { updater: AppUpdater }) {
  const isReady = useSyncExternalStore(updater.subscribe, updater.isUpdateReady)

  // The status element stays mounted, empty and without height, because screen readers only
  // announce text that is added to a live region they already know.
  return (
    <section
      aria-label={isReady ? 'App update' : undefined}
      data-update-ready={isReady ? '' : undefined}
      className={
        isReady
          ? 'hairline-t shrink-0 bg-bg-grouped pr-safe-right pb-safe-bottom pl-safe-left'
          : 'shrink-0'
      }
    >
      <div className={`flex items-center gap-1 px-2 text-[15px] ${isReady ? 'min-h-12' : ''}`}>
        <p role="status" className="flex-1 px-2">
          {isReady && 'Update Available'}
        </p>
        {isReady && (
          <>
            <button type="button" onClick={updater.dismiss} className="min-h-11 px-3 text-accent">
              Later
            </button>
            <button
              type="button"
              onClick={updater.applyUpdate}
              className="min-h-11 px-3 font-semibold text-accent"
            >
              Update
            </button>
          </>
        )}
      </div>
    </section>
  )
}
