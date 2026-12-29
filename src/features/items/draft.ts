import { z } from 'zod'
import type { Reminder } from '../../../shared/alerts'
import {
  getAlertKey,
  getDefaultAlerts,
  getFittingAlerts,
  sortAlerts,
  uniqueAlerts,
} from '../../../shared/alertChoices'
import type { LocalDate } from '../../../shared/localTime'
import {
  hasValidRepeatEnd,
  isSameRepeat,
  moveRepeat,
  NO_REPEAT,
  readRepeat,
  toStoredRule,
  type Repeat,
} from '../../../shared/repeatChoices'
import { withTimes, type NewItemTimes } from '../../../shared/newItemTimes'
import {
  createSchedule,
  getScheduleType,
  hasValidEnd,
  isInItemRange,
  isSameSchedule,
  readSchedule,
  toScheduleColumns,
  type Original,
  type Schedule,
} from '../../../shared/schedule'
import { countCharacters, toWebUrl } from '../../../shared/webUrl'
import type { Category } from '../../data/categories'
import type { Fields, ItemWithDetails } from '../../data/items'

/** What the form holds. */
export interface ItemDraft {
  categoryId: string
  title: string
  location: string
  course: string
  priority: number
  url: string
  notes: string
  /** Of the occurrence, when it is one of a series */
  schedule: Schedule
  /** NO_REPEAT for a task without a date. Its weekdays always include the one of the start. */
  repeat: Repeat
  /** Also those that do not fit the schedule now. */
  alerts: Reminder[]
}

/** The settings that a form needs. The timezone is the one of the device. */
export interface FormContext {
  now: Date
  timezone: string
  allDayAlertTime: string
}

/**
 * The first calendar that shows what a new item should be. Without a wish that is an event, because that
 * is what a calendar is for, and also when there is no calendar for tasks.
 */
export function getDefaultCategory(
  categories: readonly Category[],
  kind: 'task' | null,
): Category | undefined {
  const active = categories.filter(({ archived_at }) => archived_at === null)
  const find = (wanted: Category['kind']) => {
    const fitting = active.filter((category) => category.kind === wanted)
    return fitting.find(({ is_visible }) => is_visible) ?? fitting[0]
  }
  return (kind && find(kind)) ?? find('event') ?? active[0]
}

export function createDraft(
  category: Category | undefined,
  day: LocalDate,
  { now, timezone, allDayAlertTime }: FormContext,
  /** As chosen in the calendar */
  times?: NewItemTimes | null,
  title = '',
): ItemDraft {
  const next = createSchedule(category?.kind ?? 'event', day, now, timezone)
  const schedule = times ? withTimes(next, times) : next
  return {
    categoryId: category?.id ?? '',
    title,
    location: '',
    course: '',
    priority: 0,
    url: '',
    notes: '',
    schedule,
    repeat: NO_REPEAT,
    alerts: getDefaultAlerts(
      category?.default_minutes_before ?? [],
      getScheduleType(schedule),
      allDayAlertTime,
    ),
  }
}

/** For an occurrence of a series, the item is the one of getOccurrenceItem(). */
export function readDraft(item: ItemWithDetails, { now, timezone }: FormContext): ItemDraft {
  const { category_id, title, location, course, priority, url, notes, reminders } = item
  const schedule = readSchedule(item, now, timezone)
  return {
    categoryId: category_id,
    title,
    location,
    course,
    priority,
    url,
    notes,
    schedule,
    repeat: readRepeat(item, schedule.startDate),
    alerts: sortAlerts(
      reminders.map(({ type, minutes_before, days_before, at_time, remind_at }) => ({
        type,
        minutes_before,
        days_before,
        at_time,
        remind_at,
      })),
    ),
  }
}

const TEXTS = {
  title: { label: 'The title', max: 200, clean: (value: string) => value.trim() },
  location: { label: 'The location', max: 500, clean: (value: string) => value.trim() },
  course: { label: 'The course', max: 100, clean: (value: string) => value.trim() },
  // The first line can be indented.
  notes: { label: 'Notes', max: 10_000, clean: (value: string) => value.trimEnd() },
}

/** Checks what is saved, not what is in the field. */
const text = ({ label, max, clean }: (typeof TEXTS)[keyof typeof TEXTS]) =>
  z.string().refine((value) => countCharacters(clean(value)) <= max, {
    error: `${label} can have at most ${max.toLocaleString('en-US')} characters.`,
  })

export function createDraftSchema(timezone: string, original?: Original) {
  const draft = z.object({
    categoryId: z.string().min(1),
    title: text(TEXTS.title).refine((value) => value.trim() !== ''),
    location: text(TEXTS.location),
    course: text(TEXTS.course),
    priority: z.number().int().min(0).max(3),
    url: z.string().refine((value) => value.trim() === '' || toWebUrl(value) !== null, {
      error: 'This is not a web address.',
    }),
    notes: text(TEXTS.notes),
    schedule: z
      .custom<Schedule>()
      .refine((schedule) => hasValidEnd(schedule, timezone, original), {
        error: 'The end must be after the start.',
      })
      .refine(isInItemRange, { error: 'Choose a date between 1900 and 2199.' }),
    repeat: z.custom<Repeat>(),
    alerts: z.custom<Reminder[]>(),
  })
  return draft.refine(({ repeat, schedule }) => hasValidRepeatEnd(repeat, schedule.startDate), {
    path: ['repeat'],
    error: 'The repeating must not end before the start.',
    // Also while something else is wrong, such as a missing title
    when: () => true,
  }) satisfies z.ZodType<ItemDraft>
}

/** The name of a new item on a Mac, until it gets one of its own. */
export const getDefaultTitle = (kind: Schedule['kind']) =>
  kind === 'task' ? 'New Task' : 'New Event'

/** Whether the item is one of a series, or becomes one. */
export const repeats = ({ repeat }: Pick<ItemDraft, 'repeat'>) => repeat.choice !== 'never'

/**
 * Whether the user changed how often it repeats or when that ends. Then only all future occurrences can be
 * saved. Weekdays that moved together with the start do not count.
 */
export const isRepeatChanged = (initial: ItemDraft, draft: ItemDraft) =>
  !isSameRepeat(
    draft.repeat,
    moveRepeat(initial.repeat, initial.schedule.startDate, draft.schedule.startDate),
  )

/** Whether both mean the same, apart from the title. */
export function isSameApartFromTitle(a: ItemDraft, b: ItemDraft): boolean {
  const toKeys = (draft: ItemDraft) =>
    getFittingAlerts(draft.alerts, draft.schedule, repeats(draft)).map(getAlertKey).sort().join()
  return (
    (['categoryId', 'location', 'course', 'priority', 'url', 'notes'] as const).every(
      (name) => a[name] === b[name],
    ) &&
    isSameSchedule(a.schedule, b.schedule) &&
    isSameRepeat(a.repeat, b.repeat) &&
    toKeys(a) === toKeys(b)
  )
}

/**
 * What is saved. With the original, dates and times that the user did not change stay exactly as they
 * were, and the timezone too. An item from another timezone would move otherwise. The rule counts in the
 * timezone that is saved with it.
 */
export function toFields(draft: ItemDraft, timezone: string, original?: Original): Fields {
  const { schedule, repeat } = draft
  const columns = toScheduleColumns(schedule, timezone, original)
  const isStored =
    original !== undefined &&
    isSameSchedule(schedule, original.schedule) &&
    isSameRepeat(repeat, readRepeat(original.item, original.schedule.startDate))
  return {
    category_id: draft.categoryId,
    title: TEXTS.title.clean(draft.title),
    location: TEXTS.location.clean(draft.location),
    course: TEXTS.course.clean(draft.course),
    priority: draft.priority,
    url: draft.url.trim() === '' ? '' : (toWebUrl(draft.url) ?? ''),
    notes: TEXTS.notes.clean(draft.notes),
    rrule: isStored ? original.item.rrule : toStoredRule(repeat, columns, schedule.startDate),
    reminders: uniqueAlerts(getFittingAlerts(draft.alerts, schedule, repeats(draft))),
    ...columns,
  }
}

export type TypedTexts = Partial<Pick<ItemDraft, 'title' | 'location' | 'course' | 'url' | 'notes'>>

const TYPED = [
  ['title', 'Title'],
  ['location', 'Location'],
  ['course', 'Course'],
  ['url', 'URL'],
  ['notes', 'Notes'],
] as const

/** The texts that the user changed, for loading a newer version without losing them. */
export function getTypedTexts(initial: ItemDraft, draft: ItemDraft): TypedTexts {
  return Object.fromEntries(
    TYPED.filter(([name]) => draft[name] !== initial[name]).map(([name]) => [name, draft[name]]),
  )
}

/** Names the kept texts, and those where the newer version says something else. */
export function describeKeptTexts(typed: TypedTexts, before: ItemDraft, latest: ItemDraft): string {
  const kept = TYPED.filter(([name]) => typed[name] !== undefined && typed[name] !== latest[name])
  if (kept.length === 0) return 'This is the new version.'
  const list = (names: (typeof TYPED)[number][]) => names.map(([, label]) => label).join(', ')
  const both = kept.filter(([name]) => before[name] !== latest[name])
  const text = `This is the new version, with your own text in: ${list(kept)}.`
  return both.length === 0
    ? text
    : `${text} Saving replaces what the other device wrote in: ${list(both)}.`
}
