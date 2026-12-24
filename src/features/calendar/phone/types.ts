import type { ReactNode } from 'react'
import type { LocalDate } from '../../../../shared/localTime'

/** What every calendar view of the phone gets from its page. */
export interface PhoneViewProps {
  /** From the address: the selected day, or a day of the month or year to show. */
  date: LocalDate
  today: LocalDate
  /** Of the device. */
  timezone: string
}

export interface WithMenu {
  menu: ReactNode
}
