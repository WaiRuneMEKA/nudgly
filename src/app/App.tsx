import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router'
import { UpdateBar } from '../components/UpdateBar'
import { CalendarDataProvider } from '../data/CalendarDataProvider'
import { LoginPage } from '../features/auth/LoginPage'
import { AlertOnReturn } from '../features/notifications/AlertOnReturn'
import { PushDeviceContext } from '../features/notifications/pushContext'
import type { AppUpdater } from '../lib/appUpdater'
import type { NotificationClicks } from '../lib/notificationClicks'
import { UpdaterContext } from '../lib/updaterContext'
import type { Backend } from './backend'
import { ConfigurationPage } from './ConfigurationPage'
import { getTapOptions } from './layers'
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
function Pages({
  backend,
  notificationClicks,
}: {
  backend: Backend
  notificationClicks: NotificationClicks | undefined
}) {
  const { session, client, queryClient, push } = backend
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
      <PushDeviceContext value={push}>
        <LayerStack routes={routes} />
      </PushDeviceContext>
      <AlertOnReturn push={push} notificationClicks={notificationClicks} />
    </CalendarDataProvider>
  )
}

/** What surrounds every page. The pages are in routes.tsx. */
export function App({ backend, updater, notificationClicks }: AppProps) {
  const navigate = useNavigate()
  useEffect(
    () =>
      notificationClicks?.subscribe((path) => {
        const options = getTapOptions(path)
        if (options) void navigate(path, options)
      }),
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
            <Pages backend={backend} notificationClicks={notificationClicks} />
          </UpdaterContext>
        )}
      </div>
      {updater && <UpdateBar updater={updater} />}
    </div>
  )
}
