import { useParams } from 'react-router'
import { getYear } from '../../../shared/dateNames'
import { getLocalDate, type LocalDate } from '../../../shared/localTime'
import { isCalendarDate } from '../../../shared/monthGrid'
import { NotFoundPage } from '../../app/NotFoundPage'
import { useLayout } from '../../app/useLayout'
import { getDeviceTimezone } from '../../lib/timezone'
import { useToday } from '../../lib/useToday'
import { MacCalendar } from './MacCalendar'
import { PhoneCalendar, type CalendarView } from './PhoneCalendar'

/** The date in the address. A year means today, or its first day when it is another year. */
function getDate(params: { date?: string; year?: string }, today: LocalDate): LocalDate {
  if (params.year === undefined) return params.date ?? today
  return params.year === getYear(today) ? today : `${params.year}-01-01`
}

export function CalendarPage({ view }: { view: CalendarView }) {
  const layout = useLayout()
  const timezone = getDeviceTimezone()
  const today = getLocalDate(useToday(), timezone)
  const date = getDate(useParams(), today)

  if (!isCalendarDate(date)) return <NotFoundPage />
  if (layout === 'mac') return <MacCalendar date={date} />
  return <PhoneCalendar view={view} date={date} today={today} timezone={timezone} />
}
