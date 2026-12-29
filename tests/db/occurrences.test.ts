// The database and the app calculate the dates of a series on their own. They must always agree.
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { addDays, toLocalMs } from '../../shared/localTime'
import { getOccurrencesByDate } from '../../shared/recurrence'
import { buildRepeatRule, WEEKDAY_CODES, type RepeatRule } from '../../shared/repeatRule'
import { createAllDay } from '../../shared/testItems'

/** Always the same numbers, so that a failure can be repeated (mulberry32). */
function createRandom(seed: number) {
  let state = seed
  return (limit: number) => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % limit
  }
}

interface Case {
  first: string
  rule: string
  from: string
  to: string
}

function createCases(count: number): Case[] {
  const random = createRandom(20261224)
  // Dates that few random series would start on
  const special = ['2028-02-29', '2027-01-31', '2026-12-31', '2027-01-30', '2026-12-28', '2027-01-03']
  return Array.from({ length: count }, (_, index) => {
    const first = special[index % 12] ?? addDays('2020-01-01', random(4000))
    const until = random(2) === 0 ? null : addDays(first, random(1500))
    const start = WEEKDAY_CODES[(new Date(toLocalMs(first)).getUTCDay() + 6) % 7]
    const weekdays = WEEKDAY_CODES.filter((code) => code === start || random(3) === 0)
    const weekStart = WEEKDAY_CODES[random(7)] ?? 'SU'
    const rules: RepeatRule[] = [
      { frequency: 'daily', until },
      { frequency: 'weekly', interval: 1, weekdays, until },
      { frequency: 'weekly', interval: 2, weekdays, until },
      { frequency: 'weekly', interval: 2, weekdays, weekStart, until },
      { frequency: 'monthly', until },
      { frequency: 'yearly', until },
    ]
    const rule = rules[random(rules.length)] ?? { frequency: 'daily', until }
    const from = addDays(first, random(1200) - 100)
    return { first, rule: buildRepeatRule(rule), from, to: addDays(from, random(1000)) }
  })
}

function query(sql: string): unknown {
  const file = join(mkdtempSync(join(tmpdir(), 'nudgly-')), 'query.sql')
  writeFileSync(file, sql)
  // Without --remote this is always the local stack.
  const output = execFileSync(
    'npx',
    ['supabase', 'db', 'query', '--read-only', '--agent', 'no', '--output', 'json', '--file', file],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 100_000_000 },
  )
  return JSON.parse(output)
}

test('private.is_occurrence and private.list_occurrences agree with shared/recurrence.ts', () => {
  // Weeks that start on Sunday and on Monday give different dates here.
  const everySecondWeek = ['2026-12-27', '2026-12-28'].map((first) => ({
    first,
    rule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU',
    from: '2026-12-01',
    to: '2027-01-17',
  }))
  // Every start of the series with every start of the weeks, also far from the first week
  const weeks = WEEKDAY_CODES.flatMap((start, index) =>
    WEEKDAY_CODES.flatMap((weekStart) =>
      [2, 5].flatMap((step) => {
        const other = WEEKDAY_CODES[(index + step) % 7] ?? 'MO'
        const rule = buildRepeatRule({
          frequency: 'weekly',
          interval: 2,
          weekdays: [start, other],
          weekStart,
          until: null,
        })
        const first = addDays('2026-12-28', index)
        return ['2026-12-01', '2028-02-27'].map((from) => ({
          first,
          rule,
          from,
          to: addDays(from, 70),
        }))
      }),
    ),
  )
  const cases = [...everySecondWeek, ...weeks, ...createCases(400)]
  expect(cases.filter(({ rule }) => rule.includes('WKST')).length).toBeGreaterThan(180)
  const values = cases
    .map(({ first, rule, from, to }, id) => `(${id}, '${first}', '${rule}', '${from}', '${to}')`)
    .join(',')
  const rows = query(`
    select private.is_rrule(rule) as is_valid,
      (select coalesce(string_agg((from_date::date + n)::text, ' ' order by n), '')
        from generate_series(0, to_date::date - from_date::date) n
        where private.is_occurrence(first::date, rule, from_date::date + n)) as checked,
      (select coalesce(string_agg(on_date::text, ' ' order by number), '')
        from private.list_occurrences(first::date, rule, from_date::date, to_date::date)) as listed
    from (values ${values}) as cases (id, first, rule, from_date, to_date) order by id`)

  const expected = cases.map(({ first, rule, from, to }) => {
    const dates = getOccurrencesByDate(createAllDay(first, { rrule: rule }), [], from, to)
    const text = dates.map(({ key }) => key).join(' ')
    return { is_valid: true, checked: text, listed: text }
  })
  expect(rows).toEqual(expected)
  expect(expected.slice(0, 2).map(({ listed }) => listed)).toEqual([
    '2026-12-27 2026-12-28 2027-01-10 2027-01-11',
    '2026-12-28 2027-01-10 2027-01-11',
  ])
  // The cases must not be mostly empty.
  expect(expected.filter(({ listed }) => listed !== '').length).toBeGreaterThan(200)
}, 60_000)
