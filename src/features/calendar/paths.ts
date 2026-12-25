import type { View } from '../../../shared/calendarViews'
import { getYear } from '../../../shared/dateNames'
import type { LocalDate } from '../../../shared/localTime'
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

/** The details of an item, or of one occurrence of a series. */
export const getItemPath = (id: string, key = SINGLE_KEY) =>
  key === SINGLE_KEY ? `/items/${id}` : `/items/${id}?occurrence=${key}`
/** The form for a new item on that day. */
export const getNewItemPath = (date: LocalDate) => `/new?date=${date}`
/** The same with the times that were chosen in the calendar. */
export const getTimedItemPath = (times: NewItemTimes) => `/new?${toNewItemQuery(times)}`
