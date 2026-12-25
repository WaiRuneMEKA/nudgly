import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useForm, useWatch } from 'react-hook-form'
import { convertAlerts, getDefaultAlerts, getFittingAlerts } from '../../../shared/alertChoices'
import type { Reminder } from '../../../shared/alerts'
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
import { useNotices } from '../../lib/notices'
import { useDiscardGuard } from '../../lib/useDiscardGuard'
import { getItemPath } from '../calendar/paths'
import {
  createDraftSchema,
  getTypedTexts,
  toFields,
  type FormContext,
  type ItemDraft,
  type TypedTexts,
} from './draft'

export type Failure = 'conflict' | 'deleted' | 'series' | 'no-calendar' | 'offline' | 'refused'

export const FAILURES: Record<Failure, string> = {
  conflict:
    'This item was changed on another device. Loading the new version keeps the text that you typed, but dates, alerts and other choices are lost.',
  deleted: 'This item was deleted on another device, so it cannot be saved.',
  series: 'This item was changed to repeat on another device. It cannot be edited here yet.',
  'no-calendar': 'This calendar was deleted on another device. Choose another one.',
  offline: 'The item could not be saved. Check your connection and try again.',
  refused: 'The item could not be saved.',
}

export interface ItemFormProps {
  initial: ItemDraft
  /** The version that is being edited, or null for a new item */
  item: ItemWithDetails | null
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
  onLoadNewVersion: (item: ItemWithDetails, typed: TypedTexts, isAsked?: boolean) => void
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
  const { initial, item, categories, context, typed, onLoadNewVersion } = props
  const { timezone, allDayAlertTime } = context
  const client = useAppClient()
  const queryClient = useQueryClient()
  const notices = useNotices()
  const { close } = useLayer()
  // One id for all tries, so that a repeated request cannot create the item twice.
  const [newId] = useState(() => crypto.randomUUID())
  const { mutateAsync: saveForm } = useMutation(saveFormMutation(client))
  const tried = useRef<Fields[]>([])
  /** From before the last change between all-day and a time, until the user chooses alerts */
  const converted = useRef<Reminder[] | null>(null)

  const original = useMemo(
    () => (item ? { schedule: initial.schedule, item } : undefined),
    [item, initial],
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
  const [categoryId, schedule, storedAlerts] = useWatch({
    control,
    name: ['categoryId', 'schedule', 'alerts'],
  })
  const category = categories.find(({ id }) => id === categoryId)
  const alerts = getFittingAlerts(storedAlerts, schedule)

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
  }

  const set = <Name extends 'categoryId' | 'priority' | 'schedule' | 'alerts'>(
    name: Name,
    value: ItemDraft[Name],
  ) => {
    // The types of the library do not follow a name that is generic.
    setValue<'categoryId' | 'priority' | 'schedule' | 'alerts'>(name, value, {
      shouldDirty: true,
      shouldValidate: true,
    })
  }

  const changeSchedule = (next: Schedule, minutesBefore = category?.default_minutes_before) => {
    set('schedule', next)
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

  async function getFailure(error: unknown): Promise<Failure> {
    if (error instanceof ConflictError) return 'conflict'
    if (error instanceof NotFoundError) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.categories })
      try {
        const latest = await loadItem(client, item?.id ?? newId)
        // A new item that never arrived is not in the trash either.
        const isGone = latest ? latest.deleted_at !== null : item !== null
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
   * Gives false when it failed, so that the form has to stay open. While it is being saved, others get the
   * same answer, such as the form of the other layout.
   */
  function save(draft: ItemDraft, leave = guard.leave): Promise<boolean> {
    afterSaving.current = leave
    saving.current ??= send(draft)
    return saving.current
  }

  async function send(draft: ItemDraft): Promise<boolean> {
    setIsSaving(true)
    setFailure(null)
    const fields = toFields(draft, timezone, original)
    try {
      // After a try without an answer, the server can have another text than the one from before.
      if (!item || isDirty || tried.current.length > 0) {
        await saveForm({ item: item ?? { id: newId }, fields, tried: tried.current })
      }
    } catch (error) {
      tried.current.push(fields)
      const failure = await getFailure(error)
      saving.current = null
      // At once, because a field gets the focus back then.
      flushSync(() => {
        setFailure(failure)
        setIsSaving(false)
      })
      return false
    }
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
      const latest = await loadItem(client, item?.id ?? newId)
      if (latest?.deleted_at !== null) setFailure('deleted')
      else if (latest.rrule !== null) setFailure('series')
      else onLoadNewVersion(latest, getTypedTexts(initial, getValues()))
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
      tried.current.some((fields) => hasSameFields(fields, version)),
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
