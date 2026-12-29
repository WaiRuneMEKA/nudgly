import { createClient } from '@supabase/supabase-js'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { MAC_LAYOUT_QUERY } from '../../app/useLayout'
import { CalendarDataContext, type CalendarData } from '../../data/calendarData'
import { AppClientContext } from '../../data/client'
import { stubMatchMedia } from '../../test/matchMedia'
import { CalendarPage } from './CalendarPage'

const WIDE_QUERY = '(min-width: 1024px)'

const DATA: CalendarData = {
  items: [],
  allItems: [],
  categories: [],
  isReady: true,
  loadFailed: false,
  retryLoading: () => undefined,
  setCompleted: () => undefined,
  setCategoryVisible: () => undefined,
  moveItem: () => Promise.resolve(),
  moveOccurrence: () => Promise.resolve(),
}

beforeEach(() => {
  // jsdom has no layout and cannot scroll.
  Element.prototype.scrollTo = function (this: Element, options?: ScrollToOptions | number) {
    if (typeof options !== 'object') return
    this.scrollLeft = options.left ?? this.scrollLeft
    this.scrollTop = options.top ?? this.scrollTop
    this.dispatchEvent(new Event('scroll'))
  }

  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23, 12) })
})

afterEach(() => {
  vi.useRealTimers()
})

// Nothing is sent.
const CLIENT = createClient('https://supabase.test', 'key')

function renderPage() {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <AppClientContext value={CLIENT}>
          <CalendarDataContext value={DATA}>
            <CalendarPage view="month" />
          </CalendarDataContext>
        </AppClientContext>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

test('shows the phone layout when the Mac query does not match', () => {
  stubMatchMedia({ [MAC_LAYOUT_QUERY]: false })
  renderPage()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('December')
  expect(screen.getByRole('link', { name: 'Year 2026' })).toBeTruthy()
  expect(screen.queryByRole('group', { name: 'View' })).toBeNull()
})

test('switches layout live when the query changes', () => {
  const setMatches = stubMatchMedia({ [MAC_LAYOUT_QUERY]: false })
  renderPage()

  act(() => {
    setMatches(MAC_LAYOUT_QUERY, true)
  })
  expect(screen.getByRole('group', { name: 'View' })).toBeTruthy()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('December 2026')

  act(() => {
    setMatches(MAC_LAYOUT_QUERY, false)
  })
  expect(screen.queryByRole('group', { name: 'View' })).toBeNull()
})

test('the Mac sidebar follows the window width and can be toggled', async () => {
  const setMatches = stubMatchMedia({ [MAC_LAYOUT_QUERY]: true, [WIDE_QUERY]: true })
  const user = userEvent.setup()
  renderPage()
  const sidebar = () => screen.queryByRole('complementary', { name: 'Sidebar' })
  expect(sidebar()).toBeTruthy()

  act(() => {
    setMatches(WIDE_QUERY, false)
  })
  expect(sidebar()).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Sidebar' }))
  expect(sidebar()).toBeTruthy()
})

test('updates the month when the app returns to the foreground', () => {
  stubMatchMedia({ [MAC_LAYOUT_QUERY]: false })
  renderPage()
  vi.setSystemTime(new Date(2027, 0, 1))
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('January')
})
