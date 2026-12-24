import { describe, expect, test } from 'vitest'
import { addDays } from './localTime'
import {
  createSchedule,
  getScheduleType,
  hasValidEnd,
  isInItemRange,
  isSameSchedule,
  moveStart,
  readSchedule,
  setAllDay,
  toScheduleColumns,
  type Schedule,
} from './schedule'

const ZONE = 'Asia/Bangkok'
const NOW = new Date('2026-12-23T05:20:00Z') // 12:20 in Bangkok
const ITEM = {
  kind: 'event' as const,
  all_day: false,
  start_at: null,
  end_at: null,
  start_date: null,
  end_date: null,
  timezone: ZONE,
  rrule: null,
  deleted_at: null,
}
const event = (change: Partial<Schedule> = {}): Schedule => ({
  kind: 'event',
  hasDate: true,
  allDay: false,
  startDate: '2026-12-23',
  startTime: '22:00',
  endDate: '2026-12-24',
  endTime: '00:00',
  ...change,
})

describe('createSchedule', () => {
  test('starts at the next full hour of the day and lasts an hour', () => {
    expect(createSchedule('event', '2026-12-30', NOW, ZONE)).toMatchObject({
      startDate: '2026-12-30',
      startTime: '13:00',
      endDate: '2026-12-30',
      endTime: '14:00',
    })
  })

  test('close to midnight, today goes on to tomorrow and another day stays', () => {
    const late = new Date('2026-12-23T16:20:00Z') // 23:20
    expect(createSchedule('event', '2026-12-23', late, ZONE)).toMatchObject({
      startDate: '2026-12-24',
      startTime: '00:00',
      endTime: '01:00',
    })
    expect(createSchedule('event', '2026-12-30', late, ZONE)).toMatchObject({
      startDate: '2026-12-30',
      startTime: '23:00',
      endDate: '2026-12-31',
      endTime: '00:00',
    })
  })
})

describe('moveStart', () => {
  test('moves the end by the same amount, also over midnight', () => {
    expect(moveStart(event(), { startTime: '23:30' })).toMatchObject({
      endDate: '2026-12-24',
      endTime: '01:30',
    })
    expect(moveStart(event(), { startDate: '2026-12-31' })).toMatchObject({
      startTime: '22:00',
      endDate: '2027-01-01',
      endTime: '00:00',
    })
  })

  test('keeps the days of an all-day event', () => {
    const trip = event({ allDay: true, endDate: '2026-12-26' })
    expect(moveStart(trip, { startDate: '2027-01-30' }).endDate).toBe('2027-02-02')
  })
})

describe('setAllDay', () => {
  test('an event until midnight is on one day, and comes back as it was', () => {
    const day = setAllDay(event(), true)
    expect(day).toMatchObject({ startDate: '2026-12-23', endDate: '2026-12-23' })
    expect(setAllDay(day, false)).toEqual(event())
  })

  test.each(['2026-12-23', '2026-12-25'])('until midnight after %s, there and back', (day) => {
    const timed = event({ endDate: addDays(day, 1) })
    const allDay = setAllDay(timed, true)
    expect(allDay.endDate).toBe(day)
    expect(setAllDay(allDay, false)).toEqual(timed)
    // Moved meanwhile, it still ends at midnight.
    const moved = setAllDay(moveStart(allDay, { startDate: '2027-01-10' }), false)
    expect(moved).toEqual(moveStart(timed, { startDate: '2027-01-10' }))
  })

  test('an end that a clock shows before the start comes back too', () => {
    const night = event({ startTime: '01:45', endDate: '2026-12-23', endTime: '01:15' })
    expect(setAllDay(setAllDay(night, true), false, night)).toEqual(night)
  })

  test('an end that would be too early becomes an hour after the start', () => {
    const day = event({ allDay: true, startTime: '15:00', endDate: '2026-12-23', endTime: '09:00' })
    expect(setAllDay(day, false)).toMatchObject({ endDate: '2026-12-23', endTime: '16:00' })
  })
})

test('an end must come after the start, and an all-day event can be one day long', () => {
  const at = (endDate: string, endTime: string) => event({ endDate, endTime })
  expect(hasValidEnd(at('2026-12-23', '22:00'), ZONE)).toBe(false)
  expect(hasValidEnd(at('2026-12-23', '22:01'), ZONE)).toBe(true)
  expect(hasValidEnd(at('2026-12-22', '23:00'), ZONE)).toBe(false)
  expect(hasValidEnd({ ...at('2026-12-23', '01:00'), allDay: true }, ZONE)).toBe(true)
  expect(hasValidEnd({ ...at('2026-12-22', '23:00'), allDay: true }, ZONE)).toBe(false)
  expect(hasValidEnd({ ...at('2026-12-22', '23:00'), kind: 'task' }, ZONE)).toBe(true)
})

test('writes the columns that fit the kind', () => {
  expect(toScheduleColumns(event(), ZONE)).toEqual({
    all_day: false,
    start_at: '2026-12-23T15:00:00.000Z',
    end_at: '2026-12-23T17:00:00.000Z',
    start_date: null,
    end_date: null,
    timezone: ZONE,
  })
  expect(toScheduleColumns(event({ allDay: true }), ZONE)).toMatchObject({
    start_at: null,
    start_date: '2026-12-23',
    end_date: '2026-12-24',
  })
  expect(toScheduleColumns(event({ kind: 'task' }), ZONE)).toMatchObject({ end_at: null })
  expect(toScheduleColumns(event({ kind: 'task', allDay: true }), ZONE)).toMatchObject({
    start_date: '2026-12-23',
    end_date: '2026-12-23',
  })
  const undated = event({ kind: 'task', hasDate: false, allDay: true })
  expect(getScheduleType(undated)).toBe('undated')
  expect(toScheduleColumns(undated, ZONE)).toMatchObject({ all_day: false, start_date: null })
})

describe('readSchedule', () => {
  test.each(['Asia/Bangkok', 'America/New_York', 'Pacific/Kiritimati'])(
    'the dates of an all-day item stay the same in %s',
    (zone) => {
      const item = { ...ITEM, all_day: true, start_date: '2026-12-29', end_date: '2026-12-31' }
      const schedule = readSchedule(item, NOW, zone)
      expect(schedule).toMatchObject({ startDate: '2026-12-29', endDate: '2026-12-31' })
      expect(toScheduleColumns(schedule, zone)).toMatchObject({
        start_date: '2026-12-29',
        end_date: '2026-12-31',
      })
      // Switched to a time, it still starts on that day.
      expect(setAllDay(schedule, false).startDate).toBe('2026-12-29')
    },
  )

  test('shows a time in the timezone of the device', () => {
    const item = {
      ...ITEM,
      start_at: '2026-12-23T23:30:00+00:00',
      end_at: '2026-12-24T01:00:00+00:00',
    }
    const schedule = readSchedule(item, NOW, ZONE)
    expect(schedule).toMatchObject({
      startDate: '2026-12-24',
      startTime: '06:30',
      endDate: '2026-12-24',
      endTime: '08:00',
    })
    expect(toScheduleColumns(schedule, ZONE)).toMatchObject({
      start_at: '2026-12-23T23:30:00.000Z',
      end_at: '2026-12-24T01:00:00.000Z',
    })
  })

  test('a task without a date gets one for later', () => {
    const schedule = readSchedule({ ...ITEM, kind: 'task' }, NOW, ZONE)
    expect(schedule).toMatchObject({ hasDate: false, startDate: '2026-12-23', startTime: '13:00' })
  })
})

test('schedules are the same when only unused values differ', () => {
  const task = event({ kind: 'task' })
  expect(isSameSchedule(task, { ...task, endTime: '05:00' })).toBe(true)
  expect(isSameSchedule(event(), event({ endTime: '05:00' }))).toBe(false)
  expect(isSameSchedule(event(), task)).toBe(false)
})

test('dates that the database does not accept are out of range', () => {
  expect(isInItemRange(event())).toBe(true)
  expect(isInItemRange(event({ startDate: '1900-01-01' }))).toBe(false)
  expect(isInItemRange(event({ endDate: '2200-01-01' }))).toBe(false)
})

describe('exact times', () => {
  const NEW_YORK = 'America/New_York'
  const read = (start_at: string, end_at: string) => {
    const item = { ...ITEM, start_at, end_at }
    return { schedule: readSchedule(item, NOW, NEW_YORK), item }
  }

  test('what did not change goes back as it was', () => {
    // The second 01:30 of that night
    const original = read('2026-11-01T06:30:20+00:00', '2026-11-01T06:30:50+00:00')
    const { schedule } = original
    expect(hasValidEnd(schedule, NEW_YORK, original)).toBe(true)
    expect(toScheduleColumns(schedule, NEW_YORK, original)).toMatchObject({
      start_at: original.item.start_at,
      end_at: original.item.end_at,
      timezone: ZONE,
    })
    const longer = { ...schedule, endTime: '03:00' }
    expect(toScheduleColumns(longer, NEW_YORK, original)).toMatchObject({
      start_at: original.item.start_at,
      end_at: '2026-11-01T08:00:00.000Z',
    })
    const moved = { ...schedule, startTime: '00:10' }
    expect(toScheduleColumns(moved, NEW_YORK, original)).toMatchObject({
      start_at: '2026-11-01T04:10:00.000Z',
      end_at: original.item.end_at,
    })
  })

  test('a later end in the repeated hour is the second one', () => {
    const original = read('2026-11-01T06:30:00+00:00', '2026-11-01T08:00:00+00:00')
    const schedule = { ...original.schedule, endTime: '01:45' }
    expect(hasValidEnd(schedule, NEW_YORK, original)).toBe(true)
    expect(toScheduleColumns(schedule, NEW_YORK, original).end_at).toBe('2026-11-01T06:45:00.000Z')
  })
})

test('an event until midnight keeps a real end as a task with a time', () => {
  const schedule = {
    ...createSchedule('event', '2026-12-23', NOW, ZONE),
    startTime: '22:00',
    endDate: '2026-12-24',
    endTime: '00:00',
  }
  const task = { ...setAllDay(schedule, true), kind: 'task' as const }
  expect({ ...setAllDay({ ...task, hasDate: true }, false), kind: 'event' }).toEqual(schedule)
})
