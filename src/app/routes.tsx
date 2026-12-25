import type { RouteObject } from 'react-router'
import { CalendarPage } from '../features/calendar/CalendarPage'
import { TasksPage } from '../features/tasks/TasksPage'
import type { Backend } from './backend'
import {
  CalendarEditorPage,
  CalendarsPage,
  ItemDetailsPage,
  ItemFormPage,
  SearchPage,
  SettingsPage,
} from './lazyPages'
import { NotFoundPage } from './NotFoundPage'

export function createRoutes({ push, session }: Backend): RouteObject[] {
  return [
    { path: '/', element: <CalendarPage /> },
    { path: '/month/:date', element: <CalendarPage view="month" /> },
    { path: '/week/:date', element: <CalendarPage view="week" /> },
    { path: '/day/:date', element: <CalendarPage view="day" /> },
    { path: '/year/:year', element: <CalendarPage view="year" /> },
    { path: '/tasks', element: <TasksPage /> },
    { path: '/new', element: <ItemFormPage /> },
    { path: '/items/:id', element: <ItemDetailsPage /> },
    { path: '/items/:id/edit', element: <ItemFormPage /> },
    { path: '/search', element: <SearchPage /> },
    { path: '/calendars', element: <CalendarsPage /> },
    { path: '/calendars/new', element: <CalendarEditorPage /> },
    { path: '/calendars/:id', element: <CalendarEditorPage /> },
    { path: '/settings', element: <SettingsPage push={push} session={session} /> },
    { path: '*', element: <NotFoundPage /> },
  ]
}
