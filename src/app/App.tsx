import { Route, Routes } from 'react-router'
import { UpdateBar } from '../components/UpdateBar'
import { CalendarPage } from '../features/calendar/CalendarPage'
import { TasksPage } from '../features/tasks/TasksPage'
import type { AppUpdater } from '../lib/appUpdater'
import { NotFoundPage } from './NotFoundPage'

export function App({ updater }: { updater?: AppUpdater | undefined }) {
  return (
    <div className="flex h-dvh flex-col">
      {/* While the update bar is shown it covers the bottom safe area, so the page must not. */}
      <div className="min-h-0 flex-1 has-[+[data-update-ready]]:[--safe-bottom:0px]">
        <Routes>
          <Route path="/" element={<CalendarPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </div>
      {updater && <UpdateBar updater={updater} />}
    </div>
  )
}
