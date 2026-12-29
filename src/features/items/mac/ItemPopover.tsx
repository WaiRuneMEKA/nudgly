import { ExternalLink } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { getFirstEntry } from '../../../../shared/calendarDays'
import { getScheduleLine } from '../../../../shared/dateLines'
import { addDays, getLocalDate } from '../../../../shared/localTime'
import { SINGLE_KEY } from '../../../../shared/recurrence'
import { describeRepeat } from '../../../../shared/repeatChoices'
import { getScheduleType, moveStart, setAllDay } from '../../../../shared/schedule'
import { stepDateTime } from '../../../../shared/typedTimes'
import { toWebUrl } from '../../../../shared/webUrl'
import { ActionSheet } from '../../../components/ActionSheet'
import { useCalendarData } from '../../../data/calendarData'
import { hasSameFields, isOlder, type ItemWithDetails } from '../../../data/items'
import { hasOccurrence, type OccurrenceAddress } from '../../../data/replacedOccurrences'
import { useDeleteItem, useDeleteOccurrence } from '../../../data/useDeleteItem'
import { NO_PLACE, useItemPanel, type OpenItem } from '../../calendar/mac/openItem'
import type { AlertNoticeState } from '../../notifications/useAlertNotice'
import { getAlertRows } from '../alertFields'
import { AlertNoticeResult, AlertNoticeText } from '../AlertNotice'
import { DiscardQuestion } from '../DiscardQuestion'
import { getDefaultTitle, repeats, type ItemDraft } from '../draft'
import { findOccurrence, isDated } from '../occurrence'
import { pressEnable } from '../pressEnable'
import { createPreview, toAlone, toSeries } from '../preview'
import { PRIORITIES } from '../priorities'
import { FAILURES, type AskScope, type ItemFormState } from '../useItemForm'
import { useScopeQuestion } from '../useScopeQuestion'
import { CircleButton } from './CircleButton'
import { Checkbox, DateSummary, FIELD_TEXT, Group, Input, Row, Select } from './fields'
import { ItemView } from './ItemView'
import { RepeatFields } from './RepeatFields'
import { DateField, TIME_STEP, TimeField } from './TypedField'
import { useAutoSave } from './useAutoSave'

const UNKNOWN_COLOR = '#8E8E93'
const NAMES = [
  'categoryId',
  'title',
  'location',
  'course',
  'priority',
  'url',
  'notes',
  'schedule',
  'repeat',
  'alerts',
] as const

/** The circle of a task. A new one has to be saved first. */
function Circle({
  item,
  occurrenceKey,
  color,
}: {
  item: ItemWithDetails | undefined
  occurrenceKey: string | null
  color: string
}) {
  const { setCompleted } = useCalendarData()
  const occurrence = item?.kind === 'task' ? findOccurrence(item, occurrenceKey) : undefined
  return (
    <CircleButton
      title={item?.title ?? ''}
      color={color}
      isCompleted={occurrence !== undefined && occurrence.completedAt !== null}
      onChange={
        item && occurrence
          ? (completed) => {
              setCompleted({ itemId: item.id, key: occurrence.key, completed })
            }
          : undefined
      }
    />
  )
}

function ScheduleFields({ form }: { form: ItemFormState }) {
  const { schedule, changeSchedule, original, isWrongEnd, setOpenText, context } = form
  const { now, timezone } = context
  const today = getLocalDate(now, timezone)
  const type = getScheduleType(schedule)
  const { startDate, startTime, endDate, endTime } = schedule
  const start = (label: string, hasTime: boolean) => (
    <DateField
      label={`${label} date`}
      date={startDate}
      today={today}
      onChange={(startDate) => {
        changeSchedule(moveStart(schedule, { startDate }))
      }}
      onStep={(date, direction) => {
        changeSchedule(moveStart(schedule, { startDate: addDays(date, direction) }))
      }}
      setOpenText={setOpenText}
    >
      {hasTime && (
        <TimeField
          label={`${label} time`}
          time={startTime}
          onChange={(startTime) => {
            changeSchedule(moveStart(schedule, { startTime }))
          }}
          onStep={(time, direction) => {
            const next = stepDateTime({ date: startDate, time }, direction, TIME_STEP)
            changeSchedule(moveStart(schedule, { startDate: next.date, startTime: next.time }))
          }}
          setOpenText={setOpenText}
        />
      )}
    </DateField>
  )

  if (schedule.kind === 'task') {
    return (
      <>
        <Row label="Date">
          <Checkbox
            label="Date"
            isOn={schedule.hasDate}
            onChange={(hasDate) => {
              changeSchedule({ ...schedule, hasDate })
            }}
          />
          {schedule.hasDate && start('Due', false)}
        </Row>
        <Row label="Time">
          <Checkbox
            label="Time"
            isOn={type === 'timed'}
            onChange={(hasTime) => {
              changeSchedule(
                setAllDay({ ...schedule, hasDate: true }, !hasTime, original?.schedule),
              )
            }}
          />
          {type === 'timed' && (
            <TimeField
              label="Due time"
              time={startTime}
              onChange={(startTime) => {
                changeSchedule(moveStart(schedule, { startTime }))
              }}
              onStep={(time, direction) => {
                const next = stepDateTime({ date: startDate, time }, direction, TIME_STEP)
                changeSchedule(moveStart(schedule, { startDate: next.date, startTime: next.time }))
              }}
              setOpenText={setOpenText}
            />
          )}
        </Row>
      </>
    )
  }
  return (
    <>
      <Row label="All Day">
        <Checkbox
          label="All Day"
          isOn={schedule.allDay}
          onChange={(allDay) => {
            changeSchedule(setAllDay(schedule, allDay, original?.schedule))
          }}
        />
      </Row>
      <Row label="Starts">{start('Start', !schedule.allDay)}</Row>
      <Row label="Ends">
        <DateField
          label="End date"
          date={endDate}
          today={today}
          onChange={(endDate) => {
            changeSchedule({ ...schedule, endDate })
          }}
          onStep={(date, direction) => {
            changeSchedule({ ...schedule, endDate: addDays(date, direction) })
          }}
          setOpenText={setOpenText}
          isWrong={isWrongEnd}
        >
          {!schedule.allDay && (
            <TimeField
              label="End time"
              time={endTime}
              onChange={(endTime) => {
                changeSchedule({ ...schedule, endTime })
              }}
              onStep={(time, direction) => {
                const next = stepDateTime({ date: endDate, time }, direction, TIME_STEP)
                changeSchedule({ ...schedule, endDate: next.date, endTime: next.time })
              }}
              setOpenText={setOpenText}
              isWrong={isWrongEnd}
            />
          )}
        </DateField>
      </Row>
    </>
  )
}

function AlertFields({ form, passed }: { form: ItemFormState; passed: string | null }) {
  const { alerts, schedule, changeAlerts, setOpenText, context } = form
  const { timezone, now, allDayAlertTime } = context
  const rows = getAlertRows({
    alerts,
    schedule,
    repeats: repeats(form),
    timezone,
    allDayTime: allDayAlertTime,
    now,
    onChange: changeAlerts,
  })
  return (
    <>
      {rows.map(({ title, value, options, choose, fixed, setFixed }) => (
        <Row key={title} label="Alert">
          <Select label={title} value={value} options={options} onChange={choose} />
          {fixed && (
            <DateField
              label={`${title} date`}
              date={fixed.date}
              today={getLocalDate(now, timezone)}
              onChange={(date) => {
                setFixed(date, fixed.time)
              }}
              onStep={(date, direction) => {
                setFixed(addDays(date, direction), fixed.time)
              }}
              setOpenText={setOpenText}
            >
              <TimeField
                label={`${title} time`}
                time={fixed.time}
                onChange={(time) => {
                  setFixed(fixed.date, time)
                }}
                onStep={(time, direction) => {
                  const next = stepDateTime({ date: fixed.date, time }, direction, TIME_STEP)
                  setFixed(next.date, next.time)
                }}
                setOpenText={setOpenText}
              />
            </DateField>
          )}
        </Row>
      ))}
      {/* Always mounted, because screen readers only announce changes of known regions. */}
      <p role="status" className="pr-1 pl-21 text-label-2 not-empty:py-1">
        {passed}
      </p>
    </>
  )
}

/** Says that the alerts will not arrive, below them or below the line with the date. */
function AlertNotice({
  notice,
  isShown,
  isIndented,
}: {
  notice: AlertNoticeState
  isShown: boolean
  isIndented: boolean
}) {
  const place = isIndented ? 'pr-1 pl-21' : ''
  return (
    <>
      <AlertNoticeText
        text={isShown ? notice.text : null}
        className={`text-label-2 not-empty:pb-2 ${place}`}
      />
      {isShown && notice.canEnable && (
        <div className={`pb-2 ${place}`}>
          <button
            type="button"
            disabled={notice.isBusy}
            onClick={(event) => {
              pressEnable(notice, event)
            }}
            className="h-[22px] rounded-[5px] bg-control px-2 font-medium disabled:text-label-3"
          >
            Enable Notifications
          </button>
        </div>
      )}
      <AlertNoticeResult notice={notice} className={`text-label-2 not-empty:pb-2 ${place}`} />
    </>
  )
}

/** Moves the focus into the fields that a button has opened, because the button is gone then. */
function useRevealedFocus() {
  const isExpected = useRef(false)
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element || !isExpected.current) return
    isExpected.current = false
    element.querySelector('input')?.focus({ preventScroll: true })
  }, [])
  const expect = () => {
    isExpected.current = true
  }
  return [ref, expect] as const
}

/** What keeps the form open, or what the user should know about it. */
function Messages({ form, hasStayed }: { form: ItemFormState; hasStayed: boolean }) {
  const { failure, message, loadNewVersion, isLoading, hasLoadFailed, openTexts, control } = form
  const { errors, touchedFields } = form.formState
  const title = useWatch({ control, name: 'title' })
  const isBlank = title.trim() === ''
  const problems = [
    ...Object.values(openTexts),
    isBlank ? (hasStayed ? 'Type a title. Without one it cannot be saved.' : '') : errors.title?.message,
    errors.location?.message,
    errors.schedule?.message,
    errors.repeat?.message,
    errors.course?.message,
    // Not while the address is still being typed.
    touchedFields.url || hasStayed ? errors.url?.message : undefined,
    errors.notes?.message,
  ].filter((problem) => problem !== undefined && problem !== '')
  return (
    <div role="alert">
      {!failure && message !== null && <p className="px-2.5 pt-2.5">{message}</p>}
      {failure && (
        <div className="px-2.5 pt-2.5">
          <p>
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
              className="mt-1.5 h-[22px] rounded-[5px] bg-control px-2 font-medium disabled:text-label-3"
            >
              Load New Version
            </button>
          )}
        </div>
      )}
      {problems.map((problem) => (
        <p key={problem} className="px-2.5 pt-2.5 text-accent">
          {problem}
        </p>
      ))}
    </div>
  )
}

/**
 * Saving can give an occurrence another item and date. Where it is as soon as the calendar shows it there,
 * which is a moment before the form closes. Null before that, and when it has stayed.
 */
function getMovedAddress(
  form: ItemFormState,
  allItems: readonly ItemWithDetails[],
): OccurrenceAddress | null {
  const { item, occurrenceKey } = form
  if (!item || occurrenceKey === null) return null
  const { id, key } = form.getAddress()
  if (id === item.id && key === occurrenceKey) return null
  const isShown = allItems.some(
    (other) =>
      other.id === id && (id !== item.id || isOlder(item, other)) && hasOccurrence(other, key),
  )
  return isShown ? { id, key } : null
}

/**
 * The entry of what a try to save has created when its answer was lost. The form has the same occurrence
 * and shows it already.
 */
function getCopyId(
  form: ItemFormState,
  latest: ItemWithDetails | undefined,
  allItems: readonly ItemWithDetails[],
): string | null {
  if (form.occurrenceKey === null || !form.hasTried()) return null
  const created = allItems.find(({ id }) => id === form.newId)
  const copy = created ?? (latest && form.isTried(latest) ? latest : undefined)
  const occurrence = copy && findOccurrence(copy, null)
  return occurrence ? `${copy.id} ${occurrence.key}` : null
}

interface Props {
  form: ItemFormState
  /** The newest version that this device knows, or undefined for a new item */
  latest: ItemWithDetails | undefined
  /** Says which alerts will not be sent, because their time has passed, or null. */
  passedAlerts: string | null
  /** Whether the alerts will reach the user */
  alertNotice: AlertNoticeState
  askScope: AskScope
}

/** An item to look at and to change, beside its place in the calendar. It saves itself when it is left. */
export function ItemPopover({ form, latest, passedAlerts, alertNotice, askScope }: Props) {
  const { item, id, occurrenceKey, initial, context, control, register, guard, category, original } = form
  const { schedule, calendarOptions, changeCategory, setPriority, openTexts } = form
  const { leave, isSaving } = form
  const { timezone } = context
  const isInPanel = useItemPanel() !== null
  const deleteItem = useDeleteItem()
  const deleteOccurrence = useDeleteOccurrence()
  const [isDeleting, setIsDeleting] = useState(false)
  const { askDeleteScope, question: scopeQuestion } = useScopeQuestion()
  const { finish, cancel, stay, hasStayed } = useAutoSave(form, isDeleting, askScope)
  const [isExpanded, setIsExpanded] = useState(false)
  const [hasNotes, setHasNotes] = useState(false)
  const [hasExtras, setHasExtras] = useState(false)
  const [isDiscarding, setIsDiscarding] = useState(false)
  const [question, setQuestion] = useState(false)

  const values = useWatch({ control, name: NAMES })
  const [categoryId, title, location, course, priority, url, notes, , repeat, alerts] = values
  const isTask = schedule.kind === 'task'
  const kind = isTask ? 'Task' : 'Event'

  // Fields with something in them show, also when that came back from an older version. They stay then,
  // because a field that goes away while someone empties it takes the focus with it.
  if (!hasNotes && (url !== initial.url || notes !== initial.notes || url !== '' || notes !== '')) {
    setHasNotes(true)
  }
  const isPlain = course === '' && priority === 0 && course === initial.course
  if (!hasExtras && !isPlain) setHasExtras(true)
  // What is wrong with a date shows beside it.
  if (!isExpanded && form.isWrongEnd) setIsExpanded(true)

  // Another device can change it while it is open. What someone types here stays.
  const { isDirty } = form.formState
  const isChanged = isDirty || Object.keys(openTexts).length > 0 || form.hasTried() || isSaving
  const newerKey =
    latest?.rrule == null ? null : findOccurrence(latest, occurrenceKey)?.key
  const newer =
    !isChanged &&
    !isDeleting &&
    // Texts from the version before are only put into the form after its first render.
    Object.keys(form.typed).length === 0 &&
    item !== null &&
    latest !== undefined &&
    // The occurrence can be gone, and then there is nothing to load.
    newerKey !== undefined &&
    // The list can still be from before the version that was loaded on its own.
    isOlder(item, latest) &&
    !hasSameFields(latest, item)
      ? latest
      : null
  const { onLoadNewVersion } = form
  useEffect(() => {
    if (newer && newerKey !== undefined) onLoadNewVersion(newer, {}, newerKey, false)
  })

  const color = category?.color ?? UNKNOWN_COLOR
  const preview = useMemo(() => {
    const draft: ItemDraft = {
      categoryId,
      title,
      location,
      course,
      priority,
      url,
      notes,
      schedule,
      repeat,
      alerts,
    }
    const shown = isDiscarding ? initial : draft
    return createPreview(shown, { id, stored: latest ?? item ?? undefined, color, timezone, original })
  }, [
    categoryId,
    title,
    location,
    course,
    priority,
    url,
    notes,
    schedule,
    repeat,
    alerts,
    isDiscarding,
    initial,
    id,
    latest,
    item,
    color,
    timezone,
    original,
  ])
  const isGone = isDeleting && !(latest && hasOccurrence(latest, occurrenceKey ?? SINGLE_KEY))
  const { allItems } = useCalendarData()
  const moved = getMovedAddress(form, allItems)
  const copyId = getCopyId(form, latest, allItems)
  // Marked times are kept when it closes, so they are not saved yet either.
  const isUnsaved = (isChanged && !(isSaving && moved)) || form.isMarked
  const itemId = moved?.id ?? id
  const aloneKey = moved?.key ?? occurrenceKey
  const openItem = useMemo((): OpenItem => {
    const shown = preview && (occurrenceKey === null ? toSeries(preview) : toAlone(preview, occurrenceKey))
    const placed = shown && (occurrenceKey === null ? shown : { ...shown, rrule: null })
    const occurrence = placed && findOccurrence(placed, null)
    if (!occurrence || isGone) return { ...NO_PLACE, isChanged: isUnsaved }
    const entryId = `${itemId} ${aloneKey ?? occurrence.key}`
    if (!isDated(occurrence)) return { ...NO_PLACE, entryId, isChanged: isUnsaved }
    const { first, last } = getFirstEntry(placed, occurrence, timezone)
    return {
      entryId,
      item: { ...shown, id: itemId },
      aloneKey,
      copyId,
      days: { first, last },
      isChanged: isUnsaved,
    }
  }, [preview, isGone, isUnsaved, occurrenceKey, itemId, aloneKey, copyId, timezone])

  const [revealedFields, expectFields] = useRevealedFocus()
  const titleField = register('title')
  const titleInput = useRef<HTMLInputElement | null>(null)
  const isNew = item === null
  useLayoutEffect(() => {
    if (!isNew) return
    titleInput.current?.focus({ preventScroll: true })
    titleInput.current?.select()
  }, [isNew])

  const deleteButton = useRef<HTMLButtonElement>(null)
  const remove = async () => {
    setQuestion(false)
    if (!item) return
    const scope = occurrenceKey === null ? null : await askDeleteScope(item.kind)
    if (occurrenceKey !== null && scope === null) {
      // Safari gives a button no focus when it is clicked.
      deleteButton.current?.focus({ preventScroll: true })
      return
    }
    setIsDeleting(true)
    const hasTried = form.hasTried()
    const handleConflict = () => {
      if (isDirty || hasTried) form.showConflict()
    }
    // Not the latest version, which can have changes that do not show here.
    const isDeleted =
      occurrenceKey !== null && scope
        ? await deleteOccurrence(item, occurrenceKey, scope, handleConflict)
        : await deleteItem(latest && form.isTried(latest) ? latest : item, handleConflict)
    if (isDeleted) {
      leave()
      return
    }
    setIsDeleting(false)
    stay()
  }
  const requestDelete = () => {
    if (isSaving || isDeleting) return
    if (isChanged) setQuestion(true)
    else void remove()
  }

  const line = getScheduleLine(schedule, isInPanel)
  const webUrl = toWebUrl(url)
  const isWaiting = isSaving || isDeleting
  return (
    <>
      <ItemView
        label={isNew ? `New ${kind}` : `${kind} Details`}
        openItem={openItem}
        isNew={isNew}
        onClose={() => {
          finish('outside')
        }}
        onConfirm={() => {
          finish('return')
        }}
        onCancel={cancel}
      >
        <form
          noValidate
          inert={isWaiting}
          aria-busy={isWaiting}
          onSubmit={(event) => {
            event.preventDefault()
          }}
        >
          <Group>
            <div className="flex min-h-[38px] items-center gap-1.5 border-b border-mac-line-strong">
              {isTask && (
                <Circle
                  item={latest ?? item ?? undefined}
                  occurrenceKey={occurrenceKey}
                  color={color}
                />
              )}
              <Input
                aria-label="Title"
                placeholder={`New ${kind}`}
                {...titleField}
                ref={(element) => {
                  titleField.ref(element)
                  titleInput.current = element
                }}
                className="h-[37px] flex-1 text-[17px] font-semibold pointer-coarse:text-[17px]"
              />
              <Select
                label="Calendar"
                value={categoryId}
                options={calendarOptions}
                onChange={(id) => {
                  const kind = form.categories.find((other) => other.id === id)?.kind
                  if (isNew && kind && title === getDefaultTitle(schedule.kind)) {
                    form.setValue('title', getDefaultTitle(kind), { shouldDirty: true })
                  }
                  changeCategory(id)
                }}
                hasButton
              >
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                {isInPanel && (
                  <span className="ml-1.5 max-w-32 truncate">{category?.name ?? 'None'}</span>
                )}
              </Select>
            </div>
            <Input
              aria-label="Location"
              placeholder="Add Location"
              {...register('location')}
              className="h-[35px] w-full"
            />
          </Group>

          <Group>
            {isExpanded ? (
              <div ref={revealedFields} className="py-1.5">
                <ScheduleFields form={form} />
                <RepeatFields form={form} />
                <AlertFields form={form} passed={passedAlerts} />
              </div>
            ) : (
              <DateSummary
                {...line}
                repeat={repeats(form) ? `Repeats ${describeRepeat(repeat)}` : null}
                onOpen={() => {
                  expectFields()
                  setIsExpanded(true)
                }}
              />
            )}
            {/* A new item can have alerts that nobody has looked at. */}
            <AlertNotice
              notice={alertNotice}
              isShown={isExpanded || isNew}
              isIndented={isExpanded}
            />
          </Group>

          {(isTask || isExpanded || hasExtras) && (
            <Group>
              <div className="py-1.5">
                <Row label="Priority">
                  <Select
                    label="Priority"
                    value={String(priority)}
                    options={PRIORITIES.map((label, value) => ({ value: String(value), label }))}
                    onChange={(value) => {
                      setPriority(Number(value))
                    }}
                  />
                </Row>
                <Row label="Course">
                  <Input
                    aria-label="Course"
                    placeholder="None"
                    {...register('course')}
                    className="w-full px-1 leading-[22px]"
                  />
                </Row>
              </div>
            </Group>
          )}

          <Group>
            {hasNotes ? (
              <div ref={revealedFields}>
                <div className="flex items-center gap-1.5 border-b border-mac-line-strong">
                  <Input
                    aria-label="URL"
                    type="url"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    placeholder="Add URL"
                    {...register('url')}
                    className="h-[33px] flex-1"
                  />
                  {webUrl !== null && (
                    <a
                      href={webUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Open URL"
                      className="shrink-0 rounded-[5px] p-1 text-label-2"
                    >
                      <ExternalLink aria-hidden size={14} strokeWidth={2} />
                    </a>
                  )}
                </div>
                <textarea
                  aria-label="Notes"
                  placeholder="Add Notes"
                  rows={3}
                  {...register('notes')}
                  className={`block field-sizing-content max-h-40 min-h-16 w-full resize-none bg-transparent py-2 outline-none placeholder:text-label-3 ${FIELD_TEXT}`}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  expectFields()
                  setHasNotes(true)
                }}
                className="-mx-2.5 block min-h-[34px] w-[calc(100%+20px)] rounded-[10px] px-2.5 text-left text-label-3"
              >
                Add Notes or URL
              </button>
            )}
          </Group>
          <Messages form={form} hasStayed={hasStayed} />
          {!isNew && (
            <div className="flex justify-center pt-2">
              <button
                ref={deleteButton}
                type="button"
                onClick={requestDelete}
                className="h-[22px] rounded-[5px] px-2 text-accent"
              >
                Delete {kind}
              </button>
            </div>
          )}
        </form>
        {isSaving && (
          <p role="status" className="animate-appear-late px-2.5 pt-1 text-center text-label-2">
            Saving…
          </p>
        )}
      </ItemView>
      {/* The layer of a popover lets all clicks through. */}
      <div className="pointer-events-auto">
        {guard.isAsking && !guard.isBlocked && (
          <DiscardQuestion
            form={form}
            onDiscard={() => {
              setIsDiscarding(true)
            }}
          />
        )}
        {scopeQuestion}
        {question && (
          <ActionSheet
            message={`Are you sure you want to delete this ${kind.toLowerCase()}? Your changes are not saved.`}
            actions={[
              { label: `Delete ${kind}`, isDestructive: true, onPress: () => void remove() },
            ]}
            onCancel={() => {
              setQuestion(false)
            }}
          />
        )}
      </div>
    </>
  )
}
