import { expect, test } from 'vitest'
import { buildRepeatRule, getRepeatPattern, parseRepeatRule, type RepeatRule } from './repeatRule.ts'

// supabase/tests/calendar_tables.test.sql checks that the database accepts and rejects the same texts.
const RULES: [string, RepeatRule][] = [
  ['FREQ=DAILY', { frequency: 'daily', until: null }],
  ['FREQ=MONTHLY', { frequency: 'monthly', until: null }],
  ['FREQ=YEARLY;UNTIL=20281228', { frequency: 'yearly', until: '2028-12-28' }],
  ['FREQ=WEEKLY;BYDAY=MO', { frequency: 'weekly', interval: 1, weekdays: ['MO'], until: null }],
  [
    'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,SU;UNTIL=20270107',
    { frequency: 'weekly', interval: 2, weekdays: ['MO', 'WE', 'SU'], until: '2027-01-07' },
  ],
  [
    'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH',
    { frequency: 'weekly', interval: 2, weekdays: ['FR', 'SU'], weekStart: 'TH', until: null },
  ],
  [
    'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=MO;UNTIL=20270107',
    { frequency: 'weekly', interval: 2, weekdays: ['MO', 'WE'], weekStart: 'MO', until: '2027-01-07' },
  ],
]

test.each(RULES)('%s', (text, rule) => {
  expect(buildRepeatRule(rule)).toBe(text)
  expect(parseRepeatRule(text)).toEqual(rule)
})

test('sorts the weekdays and removes repeated ones', () => {
  expect(
    buildRepeatRule({ frequency: 'weekly', interval: 1, weekdays: ['SU', 'MO', 'SU'], until: null }),
  ).toBe('FREQ=WEEKLY;BYDAY=MO,SU')
})

test('writes the start of the weeks only where it counts and is not Sunday', () => {
  const rule = { frequency: 'weekly', interval: 2, weekdays: ['MO', 'WE'], until: null } as const
  const text = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE'
  expect(buildRepeatRule({ ...rule, weekStart: 'SU' })).toBe(text)
  expect(buildRepeatRule({ ...rule, weekStart: 'TH' })).toBe(`${text};WKST=TH`)
  expect(buildRepeatRule({ ...rule, weekStart: 'TH', weekdays: ['MO'] })).toBe(
    'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
  )
  expect(buildRepeatRule({ ...rule, weekStart: 'TH', interval: 1 })).toBe('FREQ=WEEKLY;BYDAY=MO,WE')
})

test('does not build what the database would reject', () => {
  expect(() =>
    buildRepeatRule({ frequency: 'weekly', interval: 1, weekdays: [], until: null }),
  ).toThrow(RangeError)
  expect(() => buildRepeatRule({ frequency: 'daily', until: '2027-02-30' })).toThrow(RangeError)
})

test('the pattern is the rule without its end', () => {
  for (const [text, rule] of RULES) {
    expect(getRepeatPattern(text)).toBe(buildRepeatRule({ ...rule, until: null }))
  }
})

test.each([
  '',
  'FREQ=SECONDLY',
  'FREQ=HOURLY',
  'FREQ=DAILY;INTERVAL=2',
  'FREQ=DAILY;COUNT=5',
  'freq=daily',
  'RRULE:FREQ=DAILY',
  'FREQ=DAILY\n',
  'FREQ=WEEKLY',
  'FREQ=WEEKLY;BYDAY=WE,MO',
  'FREQ=WEEKLY;BYDAY=MO,MO',
  'FREQ=WEEKLY;BYDAY=XX',
  'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO',
  'FREQ=WEEKLY;INTERVAL=3;BYDAY=MO',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=SU',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=XX',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;WKST=',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;WKST=TH',
  'FREQ=WEEKLY;BYDAY=MO,WE;WKST=TH',
  'FREQ=WEEKLY;INTERVAL=2;WKST=TH;BYDAY=MO,WE',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270107;WKST=TH',
  'FREQ=DAILY;WKST=TH',
  'FREQ=DAILY;UNTIL=20261228T000000Z',
  'FREQ=DAILY;UNTIL=20270230',
])('rejects %j', (text) => {
  expect(parseRepeatRule(text)).toBeNull()
})
