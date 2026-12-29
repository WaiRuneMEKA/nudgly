import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useForm, useWatch } from 'react-hook-form'
import { convertAlerts, getDefaultAlerts, getFittingAlerts } from '../../../shared/alertChoices'
import type { Reminder } from '../../../shared/alerts'
import { SINGLE_KEY } from '../../../shared/recurrence'
import { moveRepeat, NO_REPEAT, type Repeat } from '../../../shared/repeatChoices'
import { getScheduleType, hasValidEnd, setAllDay, type Schedule } from '../../../shared/schedule'
import { useLayer } from '../../app/layers'
import { useLayout } from '../../app/useLayout'
import { queryKeys } from '../../data/keys'
import type { Category } from '../../data/categories'
import { useAppClient } from '../../data/client'
import { ConflictError, DataError, NotFoundError } from '../../data/errors'
import {
  hasSameFields,
  loadItem,
  saveFormMutation,
  type Fields,
  type ItemWithDetails,
} from '../../data/items'
import {
  editOccurrenceMutation,
  locateOccurrence,
  type OccurrenceTry,
  type Scope,
} from '../../data/occurrences'
import {
  countReplacements,
  followReplacements,
  hasOccurrence,
} from '../../data/replacedOccurrences'
import { waitForScreen } from '../../data/waitForScreen'
import { useNotices } from '../../lib/notices'
import { useDiscardGuard } from '../../lib/useDiscardGuard'
import { getItemPath } from '../calendar/paths'
import {
  createDraftSchema,
  getTypedTexts,
  isRepeatChanged,
  repeats,
  toFields,
  type FormContext,
  type ItemDraft,
  type TypedTexts,
} from './draft'
import { findOccurrence, getEditedItem } from './occurrence'

export interface ScopeQuestion {
  kind: Schedule['kind']
  /** Whether one occurrence can be saved alone. Not when the repeating itself was changed. */
  canBeAlone: boolean
}
/** Asks which occurrences are meant. Null means Cancel. */
export type AskScope = (question: ScopeQuestion) => Promise<Scope | null>

export type Failure = 'conflict' | 'deleted' | 'no-calendar' | 'offline' | 'refused'

export const FAILURES: Record<Failure, string> = {
  conflict:
    'This item was changed on another device. Loading the new version keeps the text that you typed, but dates, alerts and other choices are lost.',
  deleted: 'This item was changed or deleted on another device, so it cannot be saved.',
  'no-calendar': 'This calendar was deleted on another device. Choose another one.',
  offline: 'The item could not be saved. Check your connection and try again.',
  refused: 'The item could not be saved.',
}

export interface ItemFormProps {
  initial: ItemDraft
  /** The version that is being edited, or null for a new item */
  item: ItemWithDetails | null
  /** Of a series, the occurrence that is being edited, otherwise null */
  occurrenceKey: string | null
  categories: Category[]
  context: FormContext
  /** Texts from an older version of this form, which the user has not saved yet */
  typed: TypedTexts
  /** Rises with every version from another device */
  count: number
  /** What the user should know about this version of the form */
  message: string | null
  /** Whether the times of a new item were marked in the calendar */
  isMarked: boolean
  onLoadNewVersion: (
    item: ItemWithDetails,
    typed: TypedTexts,
    /** Where the occurrence is in this version */
    occurrenceKey: string | null,
    isAsked?: boolean,
  ) => void
}

/** Changes the values of fields. The cursor stays where it is, also when its text is another one. */
function keepSelection(change: () => void) {
  const { activeElement: field } = document
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
    change()
    return
  }
  // Null for a checkbox
  const { value, selectionStart: start, selectionEnd: end } = field
  change()
  if (start === null || end === null || field.value === value) return
  field.setSelectionRange(start, end === value.length ? field.value.length : end)
}

/**
 * Everything that a form for an item does, for both layouts: its values and their rules, and saving with
 * the answers to a conflict. Each layout only draws it.
 */
export function useItemForm(props: ItemFormProps) {
  const { initial, item, occurrenceKey, categories, context, typed, onLoadNewVersion } = props
  const { timezone, allDayAlertTime } = context
  const client = useAppClient()
  const queryClient = useQueryClient()
  const notices = useNotices()
  const { close } = useLayer()
  // One id for all tries, so that a repeated request cannot create the item twice. An occurrence of a
  // series can need a new item too.
  const [newId, setNewId] = useState(() => crypto.randomUUID())
  const [openedAt, setOpenedAt] = useState(countReplacements)
  const { mutateAsync: saveForm } = useMutation(saveFormMutation(client))
  const { mutateAsync: saveOccurrence } = useMutation(editOccurrenceMutation(client))
  const tried = useRef<{ scope: Scope | null; fields: Fields }[]>([])
  /** From before the last change between all-day and a time, until the user chooses alerts */
  const converted = useRef<Reminder[] | null>(null)

  const original = useMemo(
    () =>
      item ? { schedule: initial.schedule, item: getEditedItem(item, occurrenceKey) } : undefined,
    [item, occurrenceKey, initial],
  )

  const resolver = useMemo(
    () => zodResolver(createDraftSchema(timezone, original)),
    [timezone, original],
  )
  const { control, register, setValue, getValues, handleSubmit, formState, reset } =
    useForm<ItemDraft>({ defaultValues: initial, mode: 'onChange', resolver })
  const shown = useRef(initial)
  useLayoutEffect(() => {
    if (shown.current !== initial) {
      // Another version. The fields stay, and so does the focus.
      shown.current = initial
      tried.current = []
      converted.current = null
      keepSelection(() => {
        reset(initial, { keepFieldsRef: true })
      })
    }
    // After the default values, so that they count as changes.
    for (const [name, value] of Object.entries(typed)) {
      setValue(name as keyof TypedTexts, value, {
        shouldDirty: true,
        shouldValidate: true,
        // Shows the errors of these texts, also for the address.
        shouldTouch: true,
      })
    }
  }, [initial, typed, reset, setValue])
  const { isDirty } = formState
  const [categoryId, schedule, repeat, storedAlerts] = useWatch({
    control,
    name: ['categoryId', 'schedule', 'repeat', 'alerts'],
  })
  const category = categories.find(({ id }) => id === categoryId)
  const alerts = getFittingAlerts(storedAlerts, schedule, repeats({ repeat }))

  /** Dates and times that are still being typed, with what is wrong with them so far */
  const [openTexts, setOpenTexts] = useState<Readonly<Record<string, string>>>({})
  const setOpenText = useCallback((label: string, problem: string | null) => {
    setOpenTexts((all) => {
      if ((all[label] ?? null) === problem) return all
      const others = Object.entries(all).filter(([other]) => other !== label)
      return Object.fromEntries(problem === null ? others : [...others, [label, problem]])
    })
  }, [])

  const [failure, setFailure] = useState<Failure | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  // On a Mac, a new item can be saved without a change. It is not lost either when that fails.
  const layout = useLayout()
  const guard = useDiscardGuard(
    isDirty ||
      Object.keys(openTexts).length > 0 ||
      isSaving ||
      (layout === 'mac' && failure !== null),
    close,
  )
  const latestGuard = useRef(guard)
  useLayoutEffect(() => {
    latestGuard.current = guard
  })
  const [isLoading, setIsLoading] = useState(false)
  const [hasLoadFailed, setHasLoadFailed] = useState(false)
  /** The answer of the request that is on its way */
  const saving = useRef<Promise<boolean>>(null)
  const afterSaving = useRef<() => void>(null)

  const [hasOwnAlerts, setHasOwnAlerts] = useState(item !== null)

  const [version, setVersion] = useState(initial)
  if (version !== initial) {
    setVersion(initial)
    setFailure(null)
    setHasOwnAlerts(item !== null)
    setOpenedAt(countReplacements())
    // The old one can have arrived. The id of a new item becomes that of the version.
    setNewId(crypto.randomUUID())
  }

  const set = <Name extends 'categoryId' | 'priority' | 'schedule' | 'repeat' | 'alerts'>(
    name: Name,
    value: ItemDraft[Name],
  ) => {
    // The types of the library do not follow a name that is generic.
    setValue<'categoryId' | 'priority' | 'schedule' | 'repeat' | 'alerts'>(name, value, {
      shouldDirty: true,
      shouldValidate: true,
    })
  }

  const changeSchedule = (next: Schedule, minutesBefore = category?.default_minutes_before) => {
    set('schedule', next)
    set(
      'repeat',
      getScheduleType(next) === 'undated'
        ? NO_REPEAT
        : moveRepeat(repeat, schedule.startDate, next.startDate),
    )
    if (!hasOwnAlerts) {
      set('alerts', getDefaultAlerts(minutesBefore ?? [], getScheduleType(next), allDayAlertTime))
    } else if (next.allDay !== schedule.allDay) {
      set('alerts', converted.current ?? convertAlerts(storedAlerts, next.allDay, allDayAlertTime))
      converted.current = storedAlerts
    }
  }

  const changeAlerts = (next: Reminder[]) => {
    setHasOwnAlerts(true)
    converted.current = null
    set('alerts', next)
  }

  const changeCategory = (id: string) => {
    const next = categories.find((other) => other.id === id)
    if (!next) return
    set('categoryId', id)
    if (failure === 'no-calendar') setFailure(null)
    const changed = { ...schedule, kind: next.kind }
    changeSchedule(
      hasValidEnd(changed, timezone, original) ? changed : setAllDay(changed, changed.allDay),
      next.default_minutes_before,
    )
  }

  /** Where the item or the occurrence is, also when an earlier try has given it another place. */
  const getAddress = () =>
    followReplacements({ id: item?.id ?? newId, key: occurrenceKey ?? SINGLE_KEY }, openedAt)

  const getTriedOccurrences = () =>
    tried.current.filter((one): one is OccurrenceTry => one.scope !== null)

  /** Asks the server where the occurrence of a series is, because tries without an answer can have arrived. */
  const locate = async () =>
    item && occurrenceKey !== null
      ? locateOccurrence(client, { item, key: occurrenceKey, newId, tried: getTriedOccurrences() })
      : undefined

  async function getFailure(error: unknown): Promise<Failure> {
    if (error instanceof ConflictError) return 'conflict'
    if (error instanceof NotFoundError) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.categories })
      try {
        const { id, key } = getAddress()
        const latest = await loadItem(client, id)
        // A new item that never arrived is not in the trash either.
        const isGone = latest ? !hasOccurrence(latest, key) : item !== null
        return isGone ? 'deleted' : 'no-calendar'
      } catch {
        return 'offline'
      }
    }
    return error instanceof DataError && error.code === '' ? 'offline' : 'refused'
  }

  /** On to whatever has asked for it, such as Back */
  const leave = () => {
    if (latestGuard.current.isBlocked) latestGuard.current.discard()
    else latestGuard.current.leave()
  }

  /**
   * Gives false when it failed, so that the form has to stay open, and also when the user has cancelled the
   * question for the scope. It is only asked for a series with changes. While it is being saved, others get
   * the same answer, such as the form of the other layout.
   */
  function save(draft: ItemDraft, askScope: AskScope, leave = guard.leave): Promise<boolean> {
    afterSaving.current = leave
    saving.current ??= send(draft, askScope)
    return saving.current
  }

  async function send(draft: ItemDraft, askScope: AskScope): Promise<boolean> {
    // After a try without an answer, the server can have another text than the one from before.
    const isChanged = !item || isDirty || tried.current.length > 0
    let scope: Scope | null = null
    if (item && occurrenceKey !== null && isChanged) {
      const { kind } = draft.schedule
      try {
        scope = await askScope({ kind, canBeAlone: !isRepeatChanged(initial, draft) })
      } finally {
        if (scope === null) saving.current = null
      }
      if (scope === null) return false
    }
    setIsSaving(true)
    setFailure(null)
    const fields = toFields(draft, timezone, original)
    try {
      if (item && occurrenceKey !== null && scope) {
        await saveOccurrence({
          item,
          key: occurrenceKey,
          newId,
          scope,
          fields,
          tried: getTriedOccurrences(),
        })
      } else if (isChanged) {
        await saveForm({
          item: item ?? { id: newId },
          fields,
          tried: tried.current.map((one) => one.fields),
        })
      }
    } catch (error) {
      tried.current.push({ scope, fields })
      const failure = await getFailure(error)
      saving.current = null
      // At once, because a field gets the focus back then.
      flushSync(() => {
        setFailure(failure)
        setIsSaving(false)
      })
      return false
    }
    // The calendar shows the old item again as soon as the form is gone. Until then, everything counts as
    // still being saved.
    if (isChanged) await waitForScreen()
    // Nothing on the screen would show that these were added.
    if (!item && category?.is_visible === false) {
      notices.show({ text: `Added to “${category.name}”, which is hidden`, lastsMs: 8000 })
    } else if (!item && getScheduleType(draft.schedule) === 'undated') {
      notices.show({
        text: 'Added without a date',
        action: { label: 'Show', to: getItemPath(newId) },
        lastsMs: 8000,
      })
    }
    afterSaving.current?.()
    return true
  }

  async function loadNewVersion() {
    setIsLoading(true)
    setHasLoadFailed(false)
    try {
      const located = getTriedOccurrences().length > 0 ? await locate() : undefined
      const { id, key } = located ?? getAddress()
      const latest = located?.item ?? (await loadItem(client, id))
      // An item that repeats now is opened at its first occurrence.
      const occurrence =
        latest && hasOccurrence(latest, key)
          ? findOccurrence(latest, key === SINGLE_KEY ? null : key)
          : undefined
      if (!latest || !occurrence) setFailure('deleted')
      else {
        const nextKey = latest.rrule === null ? null : occurrence.key
        onLoadNewVersion(latest, getTypedTexts(initial, getValues()), nextKey)
      }
    } catch {
      setHasLoadFailed(true)
    }
    setIsLoading(false)
  }

  const toOption = ({ id, name }: Category) => ({ value: id, label: name })
  // An item can stay in an archived calendar.
  const choices = categories.filter(
    ({ id, archived_at }) => archived_at === null || id === initial.categoryId,
  )
  const calendarOptions = [
    // Shown when the calendar is gone.
    ...(category ? [] : [{ value: categoryId, label: 'None' }]),
    { group: 'Events', options: choices.filter(({ kind }) => kind === 'event').map(toOption) },
    { group: 'Tasks', options: choices.filter(({ kind }) => kind === 'task').map(toOption) },
  ]

  return {
    ...props,
    /** Of the item, also of a new one */
    id: item?.id ?? newId,
    /** For the item that takes over an occurrence, or for a new item */
    newId,
    getAddress,
    original,
    control,
    register,
    setValue,
    getValues,
    handleSubmit,
    formState,
    category,
    calendarOptions,
    schedule,
    repeat,
    /** For Repeat, End Repeat and the weekdays, with the functions of shared/repeatChoices.ts */
    changeRepeat: (next: Repeat) => {
      set('repeat', next)
    },
    /** A task without a date cannot repeat. */
    canRepeat: getScheduleType(schedule) !== 'undated',
    alerts,
    isWrongEnd: schedule.kind === 'event' && !hasValidEnd(schedule, timezone, original),
    changeSchedule,
    changeCategory,
    changeAlerts,
    setPriority: (priority: number) => {
      set('priority', priority)
    },
    openTexts,
    setOpenText,
    guard,
    save,
    leave,
    isSaving,
    failure,
    /** Whether a try to save has no answer that says what the server has */
    hasTried: () => tried.current.length > 0,
    /** Whether a version comes from a try here whose answer was lost */
    isTried: (version: ItemWithDetails) =>
      tried.current.some(({ fields }) => hasSameFields(fields, version)),
    /** For another request than saving that found a newer version */
    showConflict: () => {
      setFailure('conflict')
    },
    loadNewVersion,
    isLoading,
    hasLoadFailed,
  }
}

export type ItemFormState = ReturnType<typeof useItemForm>
