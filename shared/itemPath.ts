import { SINGLE_KEY } from './recurrence.ts'

/** The details of an item, or of one occurrence of a series. */
export const getItemPath = (id: string, key = SINGLE_KEY): string =>
  key === SINGLE_KEY ? `/items/${id}` : `/items/${id}?occurrence=${key}`
