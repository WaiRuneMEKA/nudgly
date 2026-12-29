import { expect, test } from 'vitest'
import { addDays } from './localTime'
import { getOccurrencesByDate } from './recurrence'
import {
  chooseRepeat,
  describeRepeat,
  getSkippedNote,
  getStartDate,
  hasMovedAlike,
  hasValidRepeatEnd,
  isSameRepeat,
  isStartWeekday,
  moveRepeat,
  moveRepeatRule,
  NO_REPEAT,
  readRepeat,
  readRepeatRule,
  REPEAT_CHOICES,
  REPEAT_WEEKDAYS,
  toggleWeekday,
  toStoredRule,
  type Repeat,
  setRepeatEnd,
  setRepeatUntil,
} from './repeatChoices'
import { getOccurrenceItem } from './schedule'
import { createAllDay, createItem } from './testItems'

const MONDAY = '2026-12-28'
const WEEKLY: Repeat = { choice: 'weekly', weekdays: ['MO', 'WE'], until: null }

test('the choices and weekdays in their order', () => {
  expect(REPEAT_CHOICES.map(({ label }) => label)).toEqual([
    'Never',
    'Every Day',
    'Every Week',
    'Every 2 Weeks',
    'Every Month',
    'Every Year',
  ])
  expect(REPEAT_WEEKDAYS.map(({ code, name }) => `${code} ${name}`)).toEqual([
    'SU Sunday',
    'MO Monday',
    'TU Tuesday',
    'WE Wednesday',
    'TH Thursday',
    'FR Friday',
    'SA Saturday',
  ])
})

test('choosing starts with the weekday of the start and keeps the others between weekly ones', () => {
  const weekly = chooseRepeat(NO_REPEAT, 'weekly', MONDAY)
  expect(weekly).toEqual({ choice: 'weekly', weekdays: ['MO'], until: null })
  const several = toggleWeekday(toggleWeekday(weekly, 'SU', MONDAY), 'WE', MONDAY)
  expect(several.weekdays).toEqual(['MO', 'WE', 'SU'])
  const ending = { ...several, until: '2027-02-01' }
  expect(chooseRepeat(ending, 'biweekly', MONDAY)).toEqual({ ...ending, choice: 'biweekly' })
  expect(chooseRepeat(ending, 'monthly', MONDAY)).toEqual({
    choice: 'monthly',
    weekdays: [],
    until: '2027-02-01',
  })
  expect(chooseRepeat(ending, 'never', MONDAY)).toEqual(NO_REPEAT)
})

test('the weekday of the start cannot be switched off', () => {
  expect(isStartWeekday('MO', MONDAY)).toBe(true)
  expect(isStartWeekday('SU', '2026-12-27')).toBe(true)
  expect(toggleWeekday(WEEKLY, 'MO', MONDAY)).toBe(WEEKLY)
  expect(toggleWeekday(WEEKLY, 'WE', MONDAY).weekdays).toEqual(['MO'])
  expect(toggleWeekday(NO_REPEAT, 'WE', MONDAY)).toBe(NO_REPEAT)
})

test('all weekdays move with the start, and the end stays unless it is before it', () => {
  const move = (days: number, repeat = WEEKLY) => moveRepeat(repeat, MONDAY, addDays(MONDAY, days))
  expect(move(1).weekdays).toEqual(['TU', 'TH'])
  expect(move(-2).weekdays).toEqual(['MO', 'SA'])
  expect(move(12).weekdays).toEqual(['MO', 'SA'])
  expect(moveRepeat(move(-2), addDays(MONDAY, -2), MONDAY)).toEqual(WEEKLY)
  const ending = { ...WEEKLY, until: '2026-12-30' }
  expect(move(2, ending).until).toBe('2026-12-30')
  expect(move(-9, ending).until).toBe('2026-12-30')
  expect(move(3, ending).until).toBe('2026-12-31')
  expect(move(3, NO_REPEAT)).toEqual(NO_REPEAT)
})

test('an end before the start is not valid', () => {
  expect(hasValidRepeatEnd({ ...WEEKLY, until: MONDAY }, MONDAY)).toBe(true)
  expect(hasValidRepeatEnd({ ...WEEKLY, until: '2026-12-27' }, MONDAY)).toBe(false)
  expect(hasValidRepeatEnd({ ...WEEKLY, until: '2200-01-01' }, MONDAY)).toBe(false)
  expect(hasValidRepeatEnd(WEEKLY, MONDAY)).toBe(true)
  expect(hasValidRepeatEnd(NO_REPEAT, MONDAY)).toBe(true)
})

test('texts', () => {
  expect(describeRepeat(WEEKLY)).toBe('every week on Mon and Wed')
  expect(describeRepeat({ ...WEEKLY, weekdays: ['MO'] })).toBe('every week')
  expect(
    describeRepeat({ choice: 'biweekly', weekdays: ['MO', 'FR', 'SU'], until: '2027-01-07' }),
  ).toBe('every 2 weeks on Sun, Mon and Fri until Thu, Jan 7, 2027')
  expect(describeRepeat({ choice: 'yearly', weekdays: [], until: null })).toBe('every year')
})

test.each([
  ['monthly', '2027-01-28', null],
  ['monthly', '2027-01-29', 'Months without day 29 are skipped.'],
  ['monthly', '2027-01-31', 'Months without day 31 are skipped.'],
  ['yearly', '2028-02-29', 'Years without February 29 are skipped.'],
  ['yearly', '2027-01-31', null],
  ['weekly', '2027-01-31', null],
] as const)('what %s from %s skips', (choice, date, note) => {
  expect(getSkippedNote(choice, date)).toBe(note)
})

test.each([
  'FREQ=DAILY',
  'FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270107',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU',
  'FREQ=MONTHLY',
  'FREQ=YEARLY;UNTIL=20301228',
])('%s stays the same through the form', (rrule) => {
  const item = createAllDay(MONDAY, { rrule })
  expect(toStoredRule(readRepeat(item, MONDAY), item, MONDAY)).toBe(rrule)
})

test('an item of another timezone shows the weekdays and the end of the device', () => {
  // Monday 20:00 in Paris is Tuesday 02:00 in Bangkok.
  const item = createItem({
    start_at: '2026-12-28T19:00:00Z',
    timezone: 'Europe/Paris',
    rrule: 'FREQ=WEEKLY;BYDAY=MO,SU;UNTIL=20270103',
  })
  const repeat = readRepeat(item, '2026-12-29')
  expect(repeat).toEqual({ choice: 'weekly', weekdays: ['MO', 'TU'], until: '2027-01-04' })
  expect(toStoredRule(repeat, item, '2026-12-29')).toBe(item.rrule)
  // The same start in the timezone of the device
  const own = { ...item, timezone: 'Asia/Bangkok' }
  expect(toStoredRule(repeat, own, '2026-12-29')).toBe('FREQ=WEEKLY;BYDAY=MO,TU;UNTIL=20270104')
  // The other way round: early on Monday in Bangkok is Sunday in Los Angeles.
  const early = { ...item, start_at: '2026-12-27T18:00:00Z', timezone: 'Asia/Bangkok' }
  expect(readRepeat(early, '2026-12-27')).toEqual({
    choice: 'weekly',
    weekdays: ['SA', 'SU'],
    until: '2027-01-02',
  })
})

test('a task without a date does not repeat', () => {
  expect(readRepeat(createItem(), MONDAY)).toEqual(NO_REPEAT)
  expect(toStoredRule(WEEKLY, createItem(), MONDAY)).toBeNull()
})

test('a dragged series', () => {
  const move = (rrule: string, to: string) =>
    moveRepeatRule(createAllDay(MONDAY, { rrule }), createAllDay(to), 'Asia/Bangkok')
  expect(move('FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270107', '2026-12-29')).toBe(
    'FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270107',
  )
  expect(move('FREQ=MONTHLY', '2026-12-29')).toBe('FREQ=MONTHLY')
  expect(readRepeatRule('FREQ=HOURLY')).toBeNull()
})

test('a dragged series of another timezone keeps its last occurrence', () => {
  // From 02:00 to 09:00 on Tuesday in Bangkok is from Monday to Tuesday in Paris.
  const item = createItem({
    start_at: '2026-12-28T19:00:00Z',
    timezone: 'Europe/Paris',
    rrule: 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20270104',
  })
  const moved = { ...item, start_at: '2026-12-29T02:00:00Z' }
  expect(moveRepeatRule(item, moved, 'Asia/Bangkok')).toBe('FREQ=WEEKLY;BYDAY=TU;UNTIL=20270105')
})

test.each([
  'FREQ=WEEKLY;BYDAY=MO,WE,SA',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU,SU',
  'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH,SU;WKST=WE',
])('%s moved by days moves every occurrence of every week alike', (rrule) => {
  const move = (rule: string, from: string, to: string) =>
    moveRepeatRule(createAllDay(from, { rrule: rule }), createAllDay(to), 'Asia/Bangkok') ?? ''
  const list = (start: string, rule: string) =>
    getOccurrencesByDate(createAllDay(start, { rrule: rule }), [], start, addDays(start, 55)).map(
      ({ key }) => key,
    )
  for (let days = -15; days <= 15; days++) {
    const start = addDays(MONDAY, days)
    const moved = move(rrule, MONDAY, start)
    expect(list(start, moved)).toEqual(list(MONDAY, rrule).map((date) => addDays(date, days)))
    expect(list(MONDAY, move(moved, start, MONDAY))).toEqual(list(MONDAY, rrule))
  }
})

test('every second week keeps its weeks when it moves across Sunday', () => {
  const rrule = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270201'
  const move = (rule: string, from: string, to: string) =>
    moveRepeatRule(createAllDay(from, { rrule: rule }), createAllDay(to), 'Asia/Bangkok') ?? ''
  const moved = move(rrule, MONDAY, '2027-01-01')
  expect(moved).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR,SU;WKST=TH;UNTIL=20270201')
  const item = createAllDay('2027-01-01', { rrule: moved })
  expect(getOccurrencesByDate(item, [], '2027-01-01', '2027-01-17').map(({ key }) => key)).toEqual([
    '2027-01-01',
    '2027-01-03',
    '2027-01-15',
    '2027-01-17',
  ])
  expect(move(moved, '2027-01-01', MONDAY)).toBe(rrule)
  // Weeks from Sunday give the same dates here.
  expect(move(rrule, MONDAY, '2026-12-29')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;UNTIL=20270201')
})

test('the weeks of every second week in the form', () => {
  const biweekly: Repeat = { choice: 'biweekly', weekdays: ['MO', 'WE'], until: null }
  const moved = moveRepeat(biweekly, MONDAY, '2027-01-01')
  expect(moved).toStrictEqual({ ...biweekly, weekdays: ['FR', 'SU'], weekStart: 'TH' })
  // As it was, so that the form has no changes then.
  expect(moveRepeat(moved, '2027-01-01', MONDAY)).toStrictEqual(biweekly)
  // Other weekdays stay in these weeks.
  expect(toggleWeekday(moved, 'SA', '2027-01-01')).toStrictEqual({
    ...moved,
    weekdays: ['FR', 'SA', 'SU'],
  })
  // Chosen again, they start on Sunday.
  const again = chooseRepeat(chooseRepeat(moved, 'weekly', '2027-01-01'), 'biweekly', '2027-01-01')
  expect(again).toStrictEqual({ ...biweekly, weekdays: ['FR', 'SU'] })
  expect(isSameRepeat(moved, again)).toBe(false)
  expect(chooseRepeat(moved, 'biweekly', '2027-01-01')).toBe(moved)
  // One weekday has no weeks to keep.
  const single: Repeat = { ...biweekly, weekdays: ['MO'] }
  expect(moveRepeat(single, MONDAY, '2027-01-01')).toStrictEqual({ ...single, weekdays: ['FR'] })
  expect(isSameRepeat({ ...single, weekStart: 'TH' }, single)).toBe(true)
})

test.each([
  // Early on Monday in Bangkok is Sunday in Los Angeles, and late on Sunday there is Monday in Bangkok.
  ['Asia/Bangkok', '2026-12-27T18:00:00Z', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,SA', 'America/Los_Angeles'],
  ['America/Los_Angeles', '2026-12-28T02:00:00Z', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,SA,SU', 'Asia/Bangkok'],
])('every second week from %s in another timezone', (timezone, start_at, rrule, device) => {
  const item = createItem({ start_at, timezone, rrule })
  const own = { ...item, timezone: device }
  const day = getStartDate(own) ?? ''
  const repeat = readRepeat(item, day)
  expect(toStoredRule(repeat, item, day)).toBe(rrule)
  // The same moments when it is saved with the timezone of the device. Neither has other clocks in winter.
  const list = (series: typeof item) =>
    getOccurrencesByDate(series, [], '2026-12-26', '2027-02-10')
      .map(({ time }) => (time.allDay ? '' : time.start.toISOString()))
      .slice(0, 9)
  const saved = { ...own, rrule: toStoredRule(repeat, own, day) }
  expect(list(saved)).toEqual(list(item))
  expect(list(item)).toHaveLength(9)
  // And back again
  expect(toStoredRule(readRepeat(saved, getStartDate(item) ?? ''), item, getStartDate(item) ?? '')).toBe(
    rrule,
  )
})

test('an end that a later start has pushed along comes back with the start', () => {
  const ending: Repeat = { choice: 'daily', weekdays: [], until: '2027-01-10' }
  const move = (repeat: Repeat, from: string, to: string) => moveRepeat(repeat, from, to)
  const pushed = move(ending, '2027-01-05', '2027-01-20')
  expect(pushed.until).toBe('2027-01-20')
  expect(move(pushed, '2027-01-20', '2027-01-12').until).toBe('2027-01-12')
  expect(move(move(pushed, '2027-01-20', '2027-01-25'), '2027-01-25', '2027-01-05')).toStrictEqual(
    ending,
  )
  // What was chosen last counts.
  const chosen = setRepeatUntil(pushed, '2027-01-22')
  expect(move(chosen, '2027-01-20', '2027-01-05').until).toBe('2027-01-22')
  expect(move(setRepeatEnd(pushed, false, '2027-01-20'), '2027-01-20', '2027-01-05').until).toBeNull()
})

test('two are the same when they mean the same', () => {
  expect(isSameRepeat(WEEKLY, { ...WEEKLY, weekdays: ['MO', 'WE'] })).toBe(true)
  expect(isSameRepeat(WEEKLY, { ...WEEKLY, weekdays: ['MO'] })).toBe(false)
  expect(isSameRepeat(WEEKLY, { ...WEEKLY, until: MONDAY })).toBe(false)
})

test('one occurrence of a series as an item', () => {
  const allDay = createAllDay('2026-12-07', { end_date: '2026-12-08', rrule: 'FREQ=DAILY' })
  const [day] = getOccurrencesByDate(allDay, [], '2026-12-09', '2026-12-09')
  expect(day && getOccurrenceItem(allDay, day)).toEqual({
    ...allDay,
    start_date: '2026-12-09',
    end_date: '2026-12-10',
  })

  // 09:00 in New York, before and after the clocks change
  const timed = createItem({
    kind: 'event',
    start_at: '2026-03-07T14:00:00+00:00',
    end_at: '2026-03-07T15:30:00+00:00',
    timezone: 'America/New_York',
    rrule: 'FREQ=DAILY',
  })
  const [first, second] = getOccurrencesByDate(timed, [], '2026-03-07', '2026-03-08')
  expect(first && getOccurrenceItem(timed, first)).toBe(timed)
  expect(second && getOccurrenceItem(timed, second)).toEqual({
    ...timed,
    start_at: '2026-03-08T13:00:00.000Z',
    end_at: '2026-03-08T14:30:00.000Z',
  })
  const single = { ...timed, rrule: null }
  expect(first && getOccurrenceItem(single, first)).toBe(single)
})

test('an end leaves several occurrences, and stays until it is taken away', () => {
  const start = '2026-12-23'
  const daily = chooseRepeat(NO_REPEAT, 'daily', start)
  expect(setRepeatEnd(daily, true, start).until).toBe('2026-12-30')
  const yearly = chooseRepeat(NO_REPEAT, 'yearly', start)
  expect(setRepeatEnd(yearly, true, start).until).toBe('2031-12-22')
  expect(setRepeatEnd(yearly, true, '2198-01-01').until).toBe('2199-12-28')
  const ended = { ...daily, until: '2027-02-01' }
  expect(setRepeatEnd(ended, true, start)).toBe(ended)
  expect(setRepeatEnd(ended, false, start)).toEqual(daily)
  expect(setRepeatEnd(NO_REPEAT, true, start)).toEqual(NO_REPEAT)
})

test('whether all later occurrences move by the same number of days', () => {
  const alike = (before: string, after: string | null, from = '2026-12-28', to = from) =>
    hasMovedAlike(before, after, from, to)
  const WEEK = 'FREQ=WEEKLY;BYDAY=MO,WE,FR'
  expect(alike(WEEK, `${WEEK};UNTIL=20270201`)).toBe(true)
  expect(alike(`${WEEK};UNTIL=20270201`, 'FREQ=WEEKLY;BYDAY=TU,TH,SA', '2026-12-28', '2026-12-29')).toBe(true)
  expect(alike('FREQ=DAILY', 'FREQ=DAILY', '2026-12-28', '2027-01-04')).toBe(true)
  expect(alike('FREQ=MONTHLY', 'FREQ=MONTHLY', '2026-12-28', '2026-12-29')).toBe(true)
  const TWO = 'FREQ=WEEKLY;INTERVAL=2;BYDAY'
  expect(alike(`${TWO}=MO,WE`, `${TWO}=FR,SU;WKST=TH`, '2026-12-28', '2027-01-01')).toBe(true)
  // Without WKST, the Sunday would come before the Friday.
  expect(alike(`${TWO}=MO,WE`, `${TWO}=FR,SU`, '2026-12-28', '2027-01-01')).toBe(false)
  // The same number of weekdays, but others
  expect(alike(WEEK, 'FREQ=WEEKLY;BYDAY=MO,TU,WE')).toBe(false)
  // The first one has moved and the weekdays have not.
  expect(alike(WEEK, WEEK, '2026-12-28', '2026-12-30')).toBe(false)
  expect(alike(WEEK, `${TWO}=MO,WE,FR`)).toBe(false)
  expect(alike('FREQ=DAILY', 'FREQ=WEEKLY;BYDAY=MO')).toBe(false)
  expect(alike('FREQ=DAILY', null)).toBe(false)
})
