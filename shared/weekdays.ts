export interface Weekday {
  name: string
  short: string
  letter: string
  isWeekend: boolean
}

/** Days in display order. The week starts on Monday. */
export const WEEKDAYS: readonly Weekday[] = [
  { name: 'Monday', short: 'Mon', letter: 'M', isWeekend: false },
  { name: 'Tuesday', short: 'Tue', letter: 'T', isWeekend: false },
  { name: 'Wednesday', short: 'Wed', letter: 'W', isWeekend: false },
  { name: 'Thursday', short: 'Thu', letter: 'T', isWeekend: false },
  { name: 'Friday', short: 'Fri', letter: 'F', isWeekend: false },
  { name: 'Saturday', short: 'Sat', letter: 'S', isWeekend: true },
  { name: 'Sunday', short: 'Sun', letter: 'S', isWeekend: true },
]
