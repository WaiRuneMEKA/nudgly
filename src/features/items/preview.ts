import { getFirstOccurrence, SINGLE_KEY } from '../../../shared/recurrence'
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

/** Gives the completion of one occurrence to another one. The item has no other states then. */
function withCompletion(item: VisibleItem, from: string, to: string): VisibleItem {
  const completed_at =
    item.states.find(({ occurrence_key }) => occurrence_key === from)?.completed_at ?? null
  return {
    ...item,
    states:
      completed_at === null ? [] : [{ occurrence_key: to, completed_at, is_cancelled: false }],
  }
}

/** Of a series, the previewed occurrence alone. The states of the others do not belong to it. */
export const toAlone = (preview: VisibleItem, key: string) =>
  withCompletion(preview, key, SINGLE_KEY)

/** An item for which repeating was just chosen. As when it is saved, the first one stays completed. */
export function toSeries(preview: VisibleItem): VisibleItem {
  const isNew = preview.states.some(({ occurrence_key }) => occurrence_key === SINGLE_KEY)
  const first = preview.rrule === null ? undefined : getFirstOccurrence(preview, [])
  return isNew && first ? withCompletion(preview, SINGLE_KEY, first.key) : preview
}
