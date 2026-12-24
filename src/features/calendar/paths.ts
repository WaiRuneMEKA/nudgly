import { getYear } from '../../../shared/dateNames'
import type { LocalDate } from '../../../shared/localTime'
import { SINGLE_KEY } from '../../../shared/recurrence'

/** The month of the date, with that day selected. "/" is the same for today. */
export const getMonthPath = (date: LocalDate) => `/month/${date}`
export const getDayPath = (date: LocalDate) => `/day/${date}`
export const getYearPath = (date: LocalDate) => `/year/${getYear(date)}`

/** The details of an item, or of one occurrence of a series. */
export const getItemPath = (id: string, key = SINGLE_KEY) =>
  key === SINGLE_KEY ? `/items/${id}` : `/items/${id}?occurrence=${key}`
/** The form for a new item on that day. */
export const getNewItemPath = (date: LocalDate) => `/new?date=${date}`
