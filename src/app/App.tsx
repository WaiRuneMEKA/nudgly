import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router'
import { UpdateBar } from '../components/UpdateBar'
import { CalendarDataProvider } from '../data/CalendarDataProvider'
import { LoginPage } from '../features/auth/LoginPage'
import type { AppUpdater } from '../lib/appUpdater'
import type { NotificationClicks } from '../lib/notificationClicks'
import { UpdaterContext } from '../lib/updaterContext'
import type { Backend } from './backend'
import { ConfigurationPage } from './ConfigurationPage'
import { LayerStack } from './LayerStack'
import { preloadPages } from './lazyPages'
import { createRoutes } from './routes'

export interface AppProps {
  /** The names of missing settings, when the app cannot start. */
  backend: Backend | { problems: string[] }
  updater?: AppUpdater | undefined
  notificationClicks?: NotificationClicks | undefined
}

/** The address does not change for the login page, so the wanted page opens after logging in. */
function Pages({ backend }: { backend: Backend }) {
  const { session, client, queryClient } = backend
  const routes = useMemo(() => createRoutes(backend), [backend])
  const isSignedIn = useSyncExternalStore(session.subscribe, session.isSignedIn)
  useEffect(() => {
    // After the first screen and its data.
    const timer = window.setTimeout(preloadPages, 1500)
    return () => {
      window.clearTimeout(timer)
    }
  }, [])

  if (!isSignedIn) return <LoginPage session={session} />
  return (
    <CalendarDataProvider client={client} queryClient={queryClient}>
      <LayerStack routes={routes} />
    </CalendarDataProvider>
  )
}

/** What surrounds every page. The pages are in routes.tsx. */
export function App({ backend, updater, notificationClicks }: AppProps) {
  const navigate = useNavigate()
  useEffect(
    () => notificationClicks?.subscribe((path) => void navigate(path)),
    [notificationClicks, navigate],
  )

  return (
    <div className="flex h-dvh flex-col">
      {/* While the update bar is shown it covers the bottom safe area, so the page must not. */}
      <div className="min-h-0 flex-1 has-[+[data-update-ready]]:[--safe-bottom:0px]">
        {'problems' in backend ? (
          <ConfigurationPage problems={backend.problems} />
        ) : (
          <UpdaterContext value={updater}>
            <Pages backend={backend} />
          </UpdaterContext>
        )}
      </div>
      {updater && <UpdateBar updater={updater} />}
    </div>
  )
}
