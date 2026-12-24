import { compareEntries, getFirstEntry, type CalendarItem, type DayEntry } from './calendarDays.ts'
import { addDays, type LocalDate } from './localTime.ts'
import {
  getOccurrencesByDate,
  getUndatedOccurrence,
  type DatedOccurrence,
  type Occurrence,
} from './recurrence.ts'

export interface SearchableItem extends CalendarItem {
  notes: string
  course: string
  location: string
}

export interface SearchDay<Item extends SearchableItem> {
  date: LocalDate
  entries: DayEntry<Item>[]
}

export interface SearchResult<Item extends SearchableItem> {
  /** Today and later, or not over yet. The next day first. */
  upcoming: SearchDay<Item>[]
  undated: { item: Item; occurrence: Occurrence }[]
  /** The last day first. */
  past: SearchDay<Item>[]
}

/** Also makes both spellings of the Thai vowel am equal. */
const normalize = (text: string) => text.normalize('NFKC').toLowerCase()

function createFilter(query: string): ((item: SearchableItem) => boolean) | null {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return null
  return ({ title, notes, course, location }) => {
    const text = normalize([title, notes, course, location].join('\n'))
    return words.every((word) => text.includes(word))
  }
}

/** Long enough for a birthday on 29 February */
const MAX_DAYS_AHEAD = 8 * 366 + 1
const FIRST_DATE = '1900-01-01'

/** Of a series, the next occurrence, or the last one when it is over. */
function getMainOccurrence(item: SearchableItem, today: LocalDate): DatedOccurrence | undefined {
  if (item.rrule === null) {
    return getOccurrencesByDate(item, item.states, '0000-01-01', '9999-12-31')[0]
  }
  for (let from = today, days = 7; days <= MAX_DAYS_AHEAD * 8; days *= 8) {
    const to = addDays(from, days)
    const next = getOccurrencesByDate(item, item.states, from, to)[0]
    if (next) return next
    from = addDays(to, 1)
  }
  return getOccurrencesByDate(item, item.states, FIRST_DATE, today).at(-1)
}

/** Every item that contains all words of the query, whatever their case. Null without a query. */
export function searchItems<Item extends SearchableItem>(
  items: readonly Item[],
  query: string,
  today: LocalDate,
  timezone: string,
): SearchResult<Item> | null {
  const matches = createFilter(query)
  if (!matches) return null

  const undated: SearchResult<Item>['undated'] = []
  const upcoming = new Map<LocalDate, DayEntry<Item>[]>()
  const past = new Map<LocalDate, DayEntry<Item>[]>()
  for (const item of items) {
    if (!matches(item)) continue
    const occurrence = getUndatedOccurrence(item, item.states)
    if (occurrence) {
      undated.push({ item, occurrence })
      continue
    }
    const main = getMainOccurrence(item, today)
    if (!main) continue
    const { entry, first, last } = getFirstEntry(item, main, timezone)
    const days = last >= today ? upcoming : past
    const entries = days.get(first)
    if (entries) entries.push(entry)
    else days.set(first, [entry])
  }

  const toDays = (days: Map<LocalDate, DayEntry<Item>[]>, direction: 1 | -1) =>
    [...days]
      .map(([date, entries]) => ({ date, entries: entries.sort(compareEntries) }))
      .sort((a, b) => (a.date < b.date ? -direction : direction))
  undated.sort((a, b) => a.item.title.localeCompare(b.item.title))
  return { upcoming: toDays(upcoming, 1), undated, past: toDays(past, -1) }
}
