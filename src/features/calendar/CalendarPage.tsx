import { getMonthTitle } from '../../../shared/monthTitle'
import { useLayout } from '../../app/useLayout'
import { useToday } from '../../lib/useToday'
import { MacCalendar } from './MacCalendar'
import { PhoneCalendar } from './PhoneCalendar'

export function CalendarPage() {
  const layout = useLayout()
  const title = getMonthTitle(useToday())
  return layout === 'mac' ? <MacCalendar title={title} /> : <PhoneCalendar title={title} />
}
