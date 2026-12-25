import { useParams } from 'react-router'
import type { View } from '../../../shared/calendarViews'
import { getYear } from '../../../shared/dateNames'
import { getLocalDate, type LocalDate } from '../../../shared/localTime'
import { isCalendarDate } from '../../../shared/monthGrid'
import { NotFoundPage } from '../../app/NotFoundPage'
import { useLayout } from '../../app/useLayout'
import { getDeviceTimezone } from '../../lib/timezone'
import { useToday } from '../../lib/useToday'
import { MacCalendar } from './MacCalendar'
import { PhoneCalendar } from './PhoneCalendar'

/** The date in the address. A year means today, or its first day when it is another year. */
function getDate(params: { date?: string; year?: string }, today: LocalDate): LocalDate {
  if (params.year === undefined) return params.date ?? today
  return params.year === getYear(today) ? today : `${params.year}-01-01`
}

/** Without a view, a phone shows the month and a Mac what it showed last. */
export function CalendarPage({ view }: { view?: View }) {
  const layout = useLayout()
  const timezone = getDeviceTimezone()
  const today = getLocalDate(useToday(), timezone)
  const date = getDate(useParams(), today)

  if (!isCalendarDate(date)) return <NotFoundPage />
  const props = { date, today, timezone }
  if (layout === 'mac') return <MacCalendar view={view} {...props} />
  // A phone shows weeks only on its side, so upright it opens the day in the address.
  return <PhoneCalendar view={view === 'week' ? 'day' : (view ?? 'month')} {...props} />
}
