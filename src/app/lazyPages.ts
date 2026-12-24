import { lazy } from 'react'

// Not needed for the first screen. They are loaded soon after it, see preloadPages.
const pages = {
  items: () => import('../features/items'),
  calendars: () => import('../features/calendars'),
  search: () => import('../features/search/SearchPage'),
  settings: () => import('../features/settings/SettingsPage'),
}

export const ItemFormPage = lazy(async () => ({ default: (await pages.items()).ItemFormPage }))
export const ItemDetailsPage = lazy(async () => ({
  default: (await pages.items()).ItemDetailsPage,
}))
export const CalendarsPage = lazy(async () => ({
  default: (await pages.calendars()).CalendarsPage,
}))
export const CalendarEditorPage = lazy(async () => ({
  default: (await pages.calendars()).CalendarEditorPage,
}))
export const SearchPage = lazy(async () => ({ default: (await pages.search()).SearchPage }))
export const SettingsPage = lazy(async () => ({ default: (await pages.settings()).SettingsPage }))

/**
 * Loads the rest of the app, so that nothing has to wait for it later. An update of the app can also
 * remove these files while the page is still open.
 */
export function preloadPages() {
  for (const load of Object.values(pages)) {
    // Opening the page tries again.
    load().catch(() => undefined)
  }
}
