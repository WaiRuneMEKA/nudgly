import { VIEWS, type View } from '../../../shared/calendarViews'
import { getYear } from '../../../shared/dateNames'
import type { LocalDate } from '../../../shared/localTime'
import { isCalendarDate } from '../../../shared/monthGrid'
import { toNewItemQuery, type NewItemTimes } from '../../../shared/newItemTimes'
import { SINGLE_KEY } from '../../../shared/recurrence'

/** The month of the date, with that day selected. "/" is the same for today. */
export const getMonthPath = (date: LocalDate) => `/month/${date}`
export const getDayPath = (date: LocalDate) => `/day/${date}`
/** Any day of the week. */
export const getWeekPath = (date: LocalDate) => `/week/${date}`
export const getYearPath = (date: LocalDate) => `/year/${getYear(date)}`

const PATHS: Readonly<Record<View, (date: LocalDate) => string>> = {
  day: getDayPath,
  week: getWeekPath,
  month: getMonthPath,
  year: getYearPath,
}
export const getViewPath = (view: View, date: LocalDate) => PATHS[view](date)

/** The view in the address of a calendar page, or null. "/" has none. */
export const readPathView = (path: string | undefined): View | null =>
  VIEWS.find((view) => view === path?.split('/')[1]) ?? null

/** The day in the address of a calendar page, or null. A year has none, apart from its first one. */
export function readPathDay(path: string | undefined, today: LocalDate): LocalDate | null {
  const [, view, text = ''] = path?.split('/') ?? []
  if (view === 'year') return text === getYear(today) ? null : toDate(`${text}-01-01`)
  return view === 'day' || view === 'week' || view === 'month' ? toDate(text) : null
}
const toDate = (text: string): LocalDate | null => (isCalendarDate(text) ? text : null)

/** The details of an item, or of one occurrence of a series. */
export const getItemPath = (id: string, key = SINGLE_KEY) =>
  key === SINGLE_KEY ? `/items/${id}` : `/items/${id}?occurrence=${key}`
/** The form for an item, or for one occurrence of a series. */
export const getEditPath = (id: string, key = SINGLE_KEY) =>
  key === SINGLE_KEY ? `/items/${id}/edit` : `/items/${id}/edit?occurrence=${key}`
/** The form for a new item on that day. */
export const getNewItemPath = (date: LocalDate) => `/new?date=${date}`
/** The same with the times that were chosen in the calendar. */
export const getTimedItemPath = (times: NewItemTimes) => `/new?${toNewItemQuery(times)}`
