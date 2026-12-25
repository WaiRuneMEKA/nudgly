import { hasValidEnd, isInItemRange, setAllDay, type Original } from '../../../shared/schedule'
import type { ItemWithDetails } from '../../data/items'
import type { VisibleItem } from '../../data/visibleItems'
import { getDefaultTitle, toFields, type ItemDraft } from './draft'

/** The columns that only the database fills. Without a version, the item is not stored yet. */
const NEW_ITEM = {
  user_id: '',
  rrule: null,
  rev: 0,
  rev_changed_at: '',
  jobs_rev: 0,
  jobs_built_until: null,
  deleted_at: null,
  created_at: '',
  updated_at: '',
  states: [],
}

interface Options {
  id: string
  /** The stored version, or undefined for a new item */
  stored: ItemWithDetails | undefined
  color: string
  timezone: string
  original: Original | undefined
}

/** The item as the calendar shows it while it is typed, or null when that is not possible. */
export function createPreview(
  draft: ItemDraft,
  { id, stored, color, timezone, original }: Options,
): VisibleItem | null {
  const { schedule } = draft
  if (!isInItemRange(schedule)) return null
  // An end before the start is only wrong in the form.
  let shown = schedule
  if (!hasValidEnd(schedule, timezone, original)) {
    shown = schedule.allDay
      ? { ...schedule, endDate: schedule.startDate }
      : setAllDay(schedule, false)
  }
  const fields = toFields({ ...draft, schedule: shown }, timezone, original)
  return {
    ...(stored ?? NEW_ITEM),
    ...fields,
    id,
    kind: schedule.kind,
    title: fields.title === '' ? getDefaultTitle(schedule.kind) : fields.title,
    color,
  }
}
