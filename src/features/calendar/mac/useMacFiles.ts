import { useEffect, useSyncExternalStore } from 'react'
import { keepMacFiles } from '../../../lib/macFiles'

type Files = typeof import('./EventGrid')

interface State {
  files: Files | undefined
  hasFailed: boolean
  /** False after Retry has failed. An update can have removed the files, and only a reload helps then. */
  canRetry: boolean
}

let state: State = { files: undefined, hasFailed: false, canRetry: true }
let isLoading = false
const listeners = new Set<() => void>()

function setState(next: State) {
  state = next
  isLoading = false
  for (const listener of listeners) listener()
}

async function load(isRetry = false) {
  if (isLoading || state.files) return
  isLoading = true
  try {
    // Not with then(): the build would wait for the styles outside of it, and nobody notices when they
    // fail.
    const files = await import('./EventGrid')
    setState({ files, hasFailed: false, canRetry: true })
    keepMacFiles()
  } catch {
    setState({ files: undefined, hasFailed: true, canRetry: state.canRetry && !isRetry })
  }
}

const getState = () => state
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * The parts that only a Mac loads: FullCalendar, and the items beside it. After a failure they can be
 * loaded again, unlike with lazy().
 */
export function useMacFiles(isNeeded: boolean) {
  const { files, hasFailed, canRetry } = useSyncExternalStore(subscribe, getState)
  useEffect(() => {
    if (isNeeded) void load()
  }, [isNeeded])
  return { files, hasFailed, canRetry, retry: () => void load(true) }
}
