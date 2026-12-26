import { createContext } from 'react'

/** The calendar whose items stand out while the others are faded, or null for none */
export const ChosenCalendar = createContext<string | null>(null)
