// Invented data for the calendar. The tests run in Bangkok with the clock at 23 December 2026, 12:00.
const USER_ID = '00000000-0000-4000-8000-00000000000a'
const CREATED = '2026-11-01T00:00:00+00:00'

export const createCategoryRow = (id: string) => ({
  id,
  user_id: USER_ID,
  name: '',
  kind: 'event' as 'task' | 'event',
  color: '#007AFF',
  default_minutes_before: [] as number[],
  sort_order: 0,
  is_visible: true,
  archived_at: null as string | null,
  created_at: CREATED,
  updated_at: CREATED,
})
export type CategoryRow = ReturnType<typeof createCategoryRow>

export const createItemRow = (id: string) => ({
  id,
  user_id: USER_ID,
  category_id: '',
  kind: 'event' as 'task' | 'event',
  title: '',
  notes: '',
  location: '',
  url: '',
  course: '',
  priority: 0,
  all_day: false,
  start_at: null as string | null,
  end_at: null as string | null,
  start_date: null as string | null,
  end_date: null as string | null,
  timezone: 'Asia/Bangkok',
  rrule: null as string | null,
  rev: 1,
  rev_changed_at: CREATED,
  jobs_rev: 0,
  jobs_built_until: null,
  deleted_at: null as string | null,
  created_at: CREATED,
  updated_at: CREATED,
})
export type ItemRow = ReturnType<typeof createItemRow>

export interface StateRow {
  item_id: string
  occurrence_key: string
  completed_at: string | null
  is_cancelled: boolean
}

export interface DeviceRow {
  id: string
  endpoint: string
  p256dh: string
  auth: string
  device_name: string
  created_at: string
  last_success_at: string | null
}

export interface Tables {
  user_settings: object[]
  categories: CategoryRow[]
  items: ItemRow[]
  reminders: { id: string; item_id: string }[]
  occurrence_states: StateRow[]
  /** The comparison with the database has none. */
  push_subscriptions?: DeviceRow[]
}

const createId = (group: number, number: number) =>
  `${group}0000000-0000-4000-8000-${String(number).padStart(12, '0')}`

const CATEGORIES = [
  ['Homework', 'task', '#007AFF', true],
  ['Project', 'task', '#AF52DE', true],
  ['Lectures', 'event', '#34C759', true],
  ['Exams', 'event', '#FF3B30', true],
  ['Events', 'event', '#FF9500', true],
  ['Navy', 'event', '#000080', true],
  ['Paper', 'event', '#FFFFFF', true],
  ['Hidden', 'event', '#5AC8FA', false],
] as const
type CategoryName = (typeof CATEGORIES)[number][0]
const DEFAULT_ALERTS: Partial<Record<CategoryName, number[]>> = {
  Homework: [1440, 120],
  Exams: [60, 1440, 10080],
}

function createItem(
  number: number,
  name: CategoryName,
  title: string,
  change: Partial<ItemRow>,
): ItemRow {
  const index = CATEGORIES.findIndex(([category]) => category === name)
  return {
    ...createItemRow(createId(2, number)),
    category_id: createId(1, index + 1),
    kind: CATEGORIES[index]?.[1] ?? 'event',
    title,
    ...change,
  }
}

const relative = (item: number, minutes: number) => ({
  id: createId(3, item * 100_000 + minutes),
  item_id: createId(2, item),
  type: 'relative',
  minutes_before: minutes,
  days_before: null,
  at_time: null,
  remind_at: null,
})

/** Dates are days in Bangkok, such as "2026-12-23". */
const allDay = (first: string, last = first) => ({
  all_day: true,
  start_date: first,
  end_date: last,
})
const at = (day: string, start: string, end?: string, endDay = day) => ({
  start_at: `${day}T${start}:00+07:00`,
  end_at: end === undefined ? null : `${endDay}T${end}:00+07:00`,
})

export function createSampleData(): Tables {
  const items = [
    createItem(1, 'Events', 'Garden club', {
      ...allDay('2026-12-02'),
      rrule: 'FREQ=WEEKLY;BYDAY=WE,SA',
    }),
    createItem(2, 'Lectures', 'Botany', at('2026-12-08', '09:15', '11:45')),
    createItem(3, 'Lectures', 'Chemistry', at('2026-12-14', '15:15', '17:00')),
    createItem(4, 'Events', 'Choir', { ...allDay('2026-12-14') }),
    createItem(5, 'Homework', 'Lab report', { ...allDay('2026-12-19') }),
    createItem(6, 'Events', 'Band practice', at('2026-12-23', '18:15', '19:15')),
    createItem(7, 'Homework', 'Essay', at('2026-12-23', '23:30')),
    createItem(8, 'Homework', 'Reading', { ...allDay('2026-12-22') }),
    createItem(9, 'Exams', 'Mock exam', {
      ...at('2026-12-29', '09:00', '10:30'),
      location: 'Hall 4',
      course: 'Geography',
      priority: 3,
      url: 'https://example.com/exam',
      notes: 'Bring two pens.\nไม่ต้องนำเครื่องคิดเลข',
    }),
    createItem(10, 'Navy', 'Rowing', at('2026-12-29', '09:30', '11:00')),
    createItem(11, 'Paper', 'Origami', at('2026-12-29', '10:00', '10:30')),
    createItem(12, 'Project', 'Poster', at('2026-12-29', '14:00')),
    createItem(13, 'Events', 'Night train', at('2027-01-08', '22:00', '06:30', '2027-01-09')),
    createItem(14, 'Exams', 'Winter trip', {
      ...allDay('2027-01-11', '2027-01-14'),
    }),
    createItem(15, 'Hidden', 'Secret plan', at('2026-12-23', '15:00', '16:00')),
    createItem(16, 'Exams', 'A name that is much too long for the narrow screen of a phone', {
      ...allDay('2027-01-01'),
    }),
    createItem(17, 'Lectures', 'ปฐมนิเทศนักศึกษาใหม่', at('2026-12-17', '13:00', '16:00')),
    createItem(18, 'Homework', 'Someday', {}),
  ]
  return {
    user_settings: [
      {
        user_id: USER_ID,
        timezone: 'Asia/Bangkok',
        all_day_alert_time: '09:00:00',
        updated_at: CREATED,
      },
    ],
    categories: CATEGORIES.map(([name, kind, color, is_visible], index) => ({
      ...createCategoryRow(createId(1, index + 1)),
      name,
      kind,
      color,
      default_minutes_before: DEFAULT_ALERTS[name] ?? [],
      sort_order: index,
      is_visible,
      archived_at: name === 'Lectures' ? '2026-12-20T00:00:00+00:00' : null,
    })),
    items,
    reminders: [relative(9, 1440), relative(9, 120), relative(12, 0)],
    occurrence_states: [
      {
        item_id: createId(2, 8),
        occurrence_key: 'single',
        completed_at: '2026-12-22T05:00:00+00:00',
        is_cancelled: false,
      },
    ],
    // Without a device, every form with an alert would say that nobody gets it.
    push_subscriptions: [
      {
        id: 'phone',
        endpoint: 'https://push.example.com/phone',
        p256dh: 'p',
        auth: 'a',
        device_name: 'iPhone',
        created_at: '2026-12-20T05:00:00+00:00',
        last_success_at: null,
      },
    ],
  }
}

/** A user who logs in for the first time. */
export function createEmptyData(): Tables {
  return {
    user_settings: [],
    categories: [],
    items: [],
    reminders: [],
    occurrence_states: [],
    push_subscriptions: [],
  }
}
