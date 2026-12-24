import { useEffect, useSyncExternalStore } from 'react'
import { Route, Routes, useNavigate } from 'react-router'
import { UpdateBar } from '../components/UpdateBar'
import { LoginPage } from '../features/auth/LoginPage'
import { CalendarPage } from '../features/calendar/CalendarPage'
import { CalendarsPage } from '../features/calendars/CalendarsPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { TasksPage } from '../features/tasks/TasksPage'
import type { AppUpdater } from '../lib/appUpdater'
import type { NotificationClicks } from '../lib/notificationClicks'
import type { Backend } from './backend'
import { ConfigurationPage } from './ConfigurationPage'
import { NotFoundPage } from './NotFoundPage'

interface Props {
  /** The names of missing settings, when the app cannot start. */
  backend: Backend | { problems: string[] }
  updater?: AppUpdater | undefined
  notificationClicks?: NotificationClicks | undefined
}

/** The address does not change for the login page, so the wanted page opens after logging in. */
function Pages({ session, push }: Backend) {
  const isSignedIn = useSyncExternalStore(session.subscribe, session.isSignedIn)
  if (!isSignedIn) return <LoginPage session={session} />
  return (
    <Routes>
      <Route path="/" element={<CalendarPage />} />
      <Route path="/tasks" element={<TasksPage />} />
      <Route path="/calendars" element={<CalendarsPage />} />
      <Route path="/settings" element={<SettingsPage push={push} session={session} />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

export function App({ backend, updater, notificationClicks }: Props) {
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
          <Pages {...backend} />
        )}
      </div>
      {updater && <UpdateBar updater={updater} />}
    </div>
  )
}
