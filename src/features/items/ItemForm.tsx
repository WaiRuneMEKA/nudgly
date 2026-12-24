import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useForm, useWatch } from 'react-hook-form'
import { convertAlerts, getDefaultAlerts, getFittingAlerts } from '../../../shared/alertChoices'
import type { Reminder } from '../../../shared/alerts'
import {
  getScheduleType,
  hasValidEnd,
  moveStart,
  setAllDay,
  type Schedule,
} from '../../../shared/schedule'
import { useLayer } from '../../app/layers'
import { ActionSheet } from '../../components/ActionSheet'
import {
  DateRow,
  FormGroup,
  SelectRow,
  Switch,
  TextArea,
  TextField,
} from '../../components/FormRows'
import { PickerGroup } from '../../components/PickerGroup'
import { SheetButton, SheetPage } from '../../components/SheetPage'
import { queryKeys } from '../../data/keys'
import type { Category } from '../../data/categories'
import { useAppClient } from '../../data/client'
import { ConflictError, DataError, NotFoundError } from '../../data/errors'
import { loadItem, saveFormMutation, type Fields, type ItemWithDetails } from '../../data/items'
import { useNotices } from '../../lib/notices'
import { useDiscardGuard } from '../../lib/useDiscardGuard'
import { getItemPath } from '../calendar/paths'
import { AlertRows } from './AlertRows'
import { CalendarDot } from './CalendarDot'
import {
  createDraftSchema,
  getTypedTexts,
  toFields,
  type FormContext,
  type ItemDraft,
  type TypedTexts,
} from './draft'
import { PRIORITIES } from './priorities'

type Failure = 'conflict' | 'deleted' | 'series' | 'no-calendar' | 'offline' | 'refused'

const FAILURES: Record<Failure, string> = {
  conflict:
    'This item was changed on another device. Loading the new version keeps the text that you typed, but dates, alerts and other choices are lost.',
  deleted: 'This item was deleted on another device, so it cannot be saved.',
  series: 'This item was changed to repeat on another device. It cannot be edited here yet.',
  'no-calendar': 'This calendar was deleted on another device. Choose another one.',
  offline: 'The item could not be saved. Check your connection and try again.',
  refused: 'The item could not be saved.',
}

interface Props {
  initial: ItemDraft
  /** The version that is being edited, or null for a new item */
  item: ItemWithDetails | null
  categories: Category[]
  context: FormContext
  /** Texts from an older version of this form, which the user has not saved yet */
  typed: TypedTexts
  /** What the user should know about this version of the form */
  message: string | null
  onLoadNewVersion: (item: ItemWithDetails, typed: TypedTexts) => void
}

function ErrorText({ children }: { children: ReactNode }) {
  return (
    <span role="alert" className="text-accent">
      {children}
    </span>
  )
}

export function ItemForm(props: Props) {
  const { initial, item, categories, context, typed, message, onLoadNewVersion } = props
  const { timezone, now, allDayAlertTime } = context
  const client = useAppClient()
  const queryClient = useQueryClient()
  const notices = useNotices()
  const { close } = useLayer()
  const formId = useId()
  // One id for all tries, so that a repeated request cannot create the item twice.
  const [newId] = useState(() => crypto.randomUUID())
  const { mutateAsync: saveForm } = useMutation(saveFormMutation(client))
  const tried = useRef<Fields[]>([])

  const original = useMemo(
    () => (item ? { schedule: initial.schedule, item } : undefined),
    [item, initial],
  )

  const resolver = useMemo(
    () => zodResolver(createDraftSchema(timezone, original)),
    [timezone, original],
  )
  const { control, register, setValue, getValues, handleSubmit, formState } = useForm<ItemDraft>({
    defaultValues: initial,
    mode: 'onChange',
    resolver,
  })
  // After the default values, so that they count as changes.
  useEffect(() => {
    for (const [name, value] of Object.entries(typed)) {
      setValue(name as keyof TypedTexts, value, {
        shouldDirty: true,
        shouldValidate: true,
        // Shows the errors of these texts, also for the address.
        shouldTouch: true,
      })
    }
  }, [typed, setValue])
  const { errors, isDirty, isValid, isSubmitting, touchedFields } = formState
  const [categoryId, priority, schedule, storedAlerts] = useWatch({
    control,
    name: ['categoryId', 'priority', 'schedule', 'alerts'],
  })
  const category = categories.find(({ id }) => id === categoryId)
  const alerts = getFittingAlerts(storedAlerts, schedule)

  const titleField = register('title')
  const titleInput = useRef<HTMLInputElement | null>(null)
  // The keyboard comes up together with the sheet, see openKeyboard.
  useEffect(() => {
    if (!item) titleInput.current?.focus({ preventScroll: true })
  }, [item])

  const guard = useDiscardGuard(isDirty, close)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [hasLoadFailed, setHasLoadFailed] = useState(false)
  const isSaving = useRef(false)
  const [isLocked, setIsLocked] = useState(false)

  const [hasOwnAlerts, setHasOwnAlerts] = useState(item !== null)
  /** From before the last change between all-day and a time, until the user chooses alerts */
  const converted = useRef<Reminder[] | null>(null)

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

  async function save(draft: ItemDraft) {
    if (isSaving.current) return
    isSaving.current = true
    setFailure(null)
    const fields = toFields(draft, timezone, original)
    try {
      // After a try without an answer, the server can have another text than the one from before.
      if (!item || isDirty || tried.current.length > 0) {
        await saveForm({ item: item ?? { id: newId }, fields, tried: tried.current })
      }
    } catch (error) {
      tried.current.push(fields)
      setFailure(await getFailure(error))
      isSaving.current = false
      setIsLocked(false)
      return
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
    guard.leave()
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

  const isTask = schedule.kind === 'task'
  const type = getScheduleType(schedule)
  const isWrongEnd = !isTask && !hasValidEnd(schedule, timezone, original)
  const toOption = ({ id, name }: Category) => ({ value: id, label: name })
  // An item can stay in an archived calendar.
  const choices = categories.filter(
    ({ id, archived_at }) => archived_at === null || id === initial.categoryId,
  )
  // Not while the address is still being typed.
  const urlError = touchedFields.url ? errors.url?.message : undefined

  return (
    <form
      id={formId}
      noValidate
      onSubmit={(event) => {
        // A wheel that still turns stops now, before the values are read.
        flushSync(() => {
          setIsLocked(true)
        })
        void handleSubmit(save, () => {
          setIsLocked(false)
        })(event)
      }}
      onKeyDown={(event) => {
        // Return closes the keyboard. It must not save an item that is not finished.
        if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
        event.preventDefault()
        event.target.blur()
      }}
      className="h-full"
    >
      <SheetPage
        title={`${item ? 'Edit' : 'New'} ${isTask ? 'Task' : 'Event'}`}
        start={<SheetButton onClick={guard.requestLeave}>Cancel</SheetButton>}
        end={
          <SheetButton
            type="submit"
            isMain
            disabled={!isValid || isSubmitting || isLoading || !category}
          >
            {item ? 'Done' : 'Add'}
          </SheetButton>
        }
        message={
          <div role="alert">
            {!failure && message !== null && (
              <p className="hairline-b hairline-t bg-bg-row px-4 py-3 text-[15px]">{message}</p>
            )}
            {failure && (
              <div className="hairline-b hairline-t flex items-center gap-2 bg-bg-row py-1.5 pr-1 pl-4 text-[15px]">
                <p className="flex-1 py-1.5">
                  {FAILURES[failure]}
                  {failure === 'conflict' &&
                    hasLoadFailed &&
                    !isLoading &&
                    ' It could not be loaded. Check your connection.'}
                </p>
                {failure === 'conflict' && (
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => void loadNewVersion()}
                    className="min-h-11 px-3 font-semibold text-accent disabled:text-label-3"
                  >
                    Load New Version
                  </button>
                )}
              </div>
            )}
          </div>
        }
      >
        <PickerGroup isLocked={isLocked}>
          <FormGroup
            footer={
              (errors.title?.message ?? errors.location?.message) && (
                <ErrorText>{errors.title?.message ?? errors.location?.message}</ErrorText>
              )
            }
          >
            <TextField
              label="Title"
              {...titleField}
              ref={(element) => {
                titleField.ref(element)
                titleInput.current = element
              }}
            />
            <TextField label="Location" {...register('location')} />
          </FormGroup>

          <FormGroup>
            <SelectRow
              label="Calendar"
              value={categoryId}
              mark={category && <CalendarDot color={category.color} />}
              text={category?.name}
              options={[
                // Shown when the calendar is gone.
                ...(category ? [] : [{ value: categoryId, label: 'None' }]),
                {
                  group: 'Events',
                  options: choices.filter(({ kind }) => kind === 'event').map(toOption),
                },
                {
                  group: 'Tasks',
                  options: choices.filter(({ kind }) => kind === 'task').map(toOption),
                },
              ]}
              onChange={changeCategory}
            />
          </FormGroup>

          {isTask ? (
            <FormGroup>
              <DateRow
                label="Date"
                date={schedule.hasDate ? schedule.startDate : null}
                onDateChange={(startDate) => {
                  changeSchedule(moveStart(schedule, { startDate }))
                }}
                time={null}
              >
                <Switch
                  label="Date"
                  isOn={schedule.hasDate}
                  onChange={(hasDate) => {
                    changeSchedule({ ...schedule, hasDate })
                  }}
                />
              </DateRow>
              <DateRow
                label="Time"
                date={null}
                time={type === 'timed' ? schedule.startTime : null}
                timeLabel="Time"
                // Such as 23:59
                step={1}
                onTimeChange={(startTime) => {
                  changeSchedule(moveStart(schedule, { startTime }))
                  return startTime
                }}
              >
                <Switch
                  label="Time"
                  isOn={type === 'timed'}
                  onChange={(hasTime) => {
                    changeSchedule(
                      setAllDay({ ...schedule, hasDate: true }, !hasTime, original?.schedule),
                    )
                  }}
                />
              </DateRow>
            </FormGroup>
          ) : (
            <FormGroup
              footer={errors.schedule?.message && <ErrorText>{errors.schedule.message}</ErrorText>}
            >
              <div className="flex h-[52px] items-center justify-between px-4">
                <span aria-hidden>All-day</span>
                <Switch
                  label="All-day"
                  isOn={schedule.allDay}
                  onChange={(allDay) => {
                    changeSchedule(setAllDay(schedule, allDay, original?.schedule))
                  }}
                />
              </div>
              <DateRow
                label="Starts"
                date={schedule.startDate}
                onDateChange={(startDate) => {
                  changeSchedule(moveStart(schedule, { startDate }))
                }}
                time={schedule.allDay ? null : schedule.startTime}
                onTimeChange={(startTime) => {
                  changeSchedule(moveStart(schedule, { startTime }))
                  return startTime
                }}
              />
              <DateRow
                label="Ends"
                date={schedule.endDate}
                onDateChange={(endDate) => {
                  changeSchedule({ ...schedule, endDate })
                }}
                time={schedule.allDay ? null : schedule.endTime}
                onTimeChange={(endTime) => {
                  changeSchedule({ ...schedule, endTime })
                  return endTime
                }}
                isWrong={isWrongEnd}
              />
            </FormGroup>
          )}

          <AlertRows
            key={type}
            alerts={alerts}
            schedule={schedule}
            timezone={timezone}
            allDayTime={allDayAlertTime}
            now={now}
            onChange={(next) => {
              setHasOwnAlerts(true)
              converted.current = null
              set('alerts', next)
            }}
          />

          <FormGroup
            footer={errors.course?.message && <ErrorText>{errors.course.message}</ErrorText>}
          >
            <TextField label="Course" isHigh {...register('course')} />
            <SelectRow
              label="Priority"
              value={String(priority)}
              options={PRIORITIES.map((label, value) => ({ value: String(value), label }))}
              onChange={(value) => {
                set('priority', Number(value))
              }}
            />
          </FormGroup>

          <FormGroup
            footer={
              (urlError ?? errors.notes?.message) && (
                <ErrorText>{urlError ?? errors.notes?.message}</ErrorText>
              )
            }
          >
            <TextField
              label="URL"
              isHigh
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              {...register('url')}
            />
            <TextArea label="Notes" {...register('notes')} />
          </FormGroup>
        </PickerGroup>
      </SheetPage>

      {guard.isAsking && (
        <ActionSheet
          message={
            item
              ? 'Are you sure you want to discard your changes?'
              : `Are you sure you want to discard this new ${isTask ? 'task' : 'event'}?`
          }
          actions={[{ label: 'Discard Changes', isDestructive: true, onPress: guard.discard }]}
          cancelLabel="Keep Editing"
          onCancel={guard.keep}
        />
      )}
    </form>
  )
}
