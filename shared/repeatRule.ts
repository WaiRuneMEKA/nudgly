import { isLocalDate, type LocalDate } from './localTime.ts'

export const WEEKDAY_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const
export type WeekdayCode = (typeof WEEKDAY_CODES)[number]

export type RepeatRule = {
  /** The last date on which it may repeat, in the timezone of the item. Null means forever. */
  until: LocalDate | null
} & (
  | { frequency: 'daily' | 'monthly' | 'yearly' }
  | {
      frequency: 'weekly'
      interval: 1 | 2
      weekdays: readonly WeekdayCode[]
      /**
       * Where the weeks start, which decides what belongs to the same one of every second week. Left out,
       * they start on Sunday. Only several weekdays of every second week can have it.
       */
      weekStart?: WeekdayCode
    }
)

/**
 * The text for items.rrule. Every rule has exactly one spelling, and the database accepts no other,
 * see private.is_rrule in supabase/migrations.
 */
export function buildRepeatRule(rule: RepeatRule): string {
  const parts = [`FREQ=${rule.frequency.toUpperCase()}`]
  if (rule.frequency === 'weekly') {
    const weekdays = WEEKDAY_CODES.filter((code) => rule.weekdays.includes(code))
    if (weekdays.length === 0) throw new RangeError('A weekly rule needs a weekday')
    if (rule.interval === 2) parts.push('INTERVAL=2')
    parts.push(`BYDAY=${weekdays.join(',')}`)
    const { weekStart = 'SU' } = rule
    if (rule.interval === 2 && weekdays.length > 1 && weekStart !== 'SU') {
      parts.push(`WKST=${weekStart}`)
    }
  }
  if (rule.until !== null) {
    if (!isLocalDate(rule.until)) throw new RangeError('The end of a rule must be a date')
    parts.push(`UNTIL=${rule.until.replaceAll('-', '')}`)
  }
  return parts.join(';')
}

/** The rule without its end, which says how the dates repeat. */
export const getRepeatPattern = (rrule: string): string => rrule.replace(/;UNTIL=.*$/, '')

const PATTERN =
  /^FREQ=(?:(DAILY|MONTHLY|YEARLY)|WEEKLY(;INTERVAL=2)?;BYDAY=([A-Z,]+)(?:;WKST=([A-Z]{2}))?)(?:;UNTIL=(\d{4})(\d{2})(\d{2}))?$/

/** Returns null for anything that buildRepeatRule does not write. */
export function parseRepeatRule(text: string): RepeatRule | null {
  const match = PATTERN.exec(text)
  if (!match) return null
  const [, simple, everySecond, days, start, year, month, day] = match
  const until = year && month && day ? `${year}-${month}-${day}` : null
  if (until !== null && !isLocalDate(until)) return null
  if (simple) {
    return { frequency: simple.toLowerCase() as 'daily' | 'monthly' | 'yearly', until }
  }

  const given = days?.split(',') ?? []
  const weekdays = WEEKDAY_CODES.filter((code) => given.includes(code))
  // Also rejects unknown and repeated days, and another order.
  if (weekdays.join(',') !== days) return null
  const interval = everySecond ? 2 : 1
  if (start === undefined) return { frequency: 'weekly', interval, weekdays, until }
  const weekStart = WEEKDAY_CODES.find((code) => code === start)
  if (!weekStart || weekStart === 'SU' || interval === 1 || weekdays.length < 2) return null
  return { frequency: 'weekly', interval, weekdays, weekStart, until }
}
