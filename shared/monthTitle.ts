export interface MonthTitle {
  month: string
  year: string
}

/** Month name and year of a moment, read in the device's timezone. */
export function getMonthTitle(date: Date): MonthTitle {
  return {
    month: date.toLocaleDateString('en-US', { month: 'long' }),
    year: String(date.getFullYear()),
  }
}
