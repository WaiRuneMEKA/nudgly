import { createElement, lazy, useState, type ComponentType } from 'react'

// Not needed for the first screen. They are loaded soon after it, see preloadPages.
const pages = {
  items: () => import('../features/items'),
  calendars: () => import('../features/calendars'),
  search: () => import('../features/search/SearchPage'),
  settings: () => import('../features/settings/SettingsPage'),
}

const loaders: (() => Promise<void>)[] = []

/**
 * A page that has been loaded already is there at once. lazy() alone would show nothing for a moment
 * the first time, just when the page should move in.
 */
function createPage<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): ComponentType<Props> {
  let loaded: ComponentType<Props> | undefined
  const Lazy = lazy(async () => ({ default: await load() })) as unknown as ComponentType<Props>
  loaders.push(async () => {
    loaded = await load()
  })
  return function LoadedPage(props) {
    const [Page] = useState<ComponentType<Props>>(() => loaded ?? Lazy)
    return createElement(Page, props)
  }
}
export const ItemFormPage = createPage(async () => (await pages.items()).ItemFormPage)
export const ItemDetailsPage = createPage(async () => (await pages.items()).ItemDetailsPage)
export const CalendarsPage = createPage(async () => (await pages.calendars()).CalendarsPage)
export const CalendarEditorPage = createPage(
  async () => (await pages.calendars()).CalendarEditorPage,
)
export const SearchPage = createPage(async () => (await pages.search()).SearchPage)
export const SettingsPage = createPage(async () => (await pages.settings()).SettingsPage)

/**
 * Loads the rest of the app, so that nothing has to wait for it later. An update of the app can also
 * remove these files while the page is still open.
 */
export function preloadPages() {
  for (const load of loaders) {
    // Opening the page tries again.
    load().catch(() => undefined)
  }
}
