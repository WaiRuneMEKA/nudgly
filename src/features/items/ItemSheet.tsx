import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useWatch } from 'react-hook-form'
import { getScheduleType, moveStart, setAllDay } from '../../../shared/schedule'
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
import type { AlertNoticeState } from '../notifications/useAlertNotice'
import { AlertRows } from './AlertRows'
import { CalendarDot } from './CalendarDot'
import { repeats } from './draft'
import { PRIORITIES } from './priorities'
import { RepeatRows } from './RepeatRows'
import { FAILURES, type AskScope, type ItemFormState } from './useItemForm'

function ErrorText({ children }: { children: ReactNode }) {
  return (
    <span role="alert" className="text-accent">
      {children}
    </span>
  )
}

interface Props {
  form: ItemFormState
  /** Says which alerts will not be sent, because their time has passed, or null. */
  passedAlerts: string | null
  /** Whether the alerts will reach the user */
  alertNotice: AlertNoticeState
  askScope: AskScope
}

/** The form as a sheet, as on an iPhone. */
export function ItemSheet({ form, passedAlerts, alertNotice, askScope }: Props) {
  const { item, context, message, control, register, handleSubmit, formState, guard, save } = form
  const { category, calendarOptions, schedule, alerts, original, isWrongEnd, setPriority } = form
  const { changeSchedule, changeCategory, changeAlerts } = form
  const { failure, isSaving, isLoading, hasLoadFailed, loadNewVersion } = form
  const { timezone, now, allDayAlertTime } = context
  const { errors, isValid, isSubmitting, touchedFields } = formState
  const [categoryId, priority] = useWatch({ control, name: ['categoryId', 'priority'] })
  const formId = useId()
  const [isLocked, setIsLocked] = useState(false)
  /** The button that gets the focus back after Cancel, as soon as it can be used again */
  const cancelledBy = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (isSubmitting) return
    cancelledBy.current?.focus({ preventScroll: true })
    cancelledBy.current = null
  }, [isSubmitting])

  const titleField = register('title')
  const titleInput = useRef<HTMLInputElement | null>(null)
  // The keyboard comes up together with the sheet, see openKeyboard.
  useEffect(() => {
    if (!item) titleInput.current?.focus({ preventScroll: true })
  }, [item])

  const isTask = schedule.kind === 'task'
  const type = getScheduleType(schedule)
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
        const unlock = () => {
          setIsLocked(false)
        }
        const { submitter } = event.nativeEvent
        const ask: AskScope = async (question) => {
          const scope = await askScope(question)
          if (scope === null) cancelledBy.current = submitter
          return scope
        }
        void handleSubmit(async (draft) => {
          if (!(await save(draft, ask))) unlock()
        }, unlock)(event)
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
        {/* What is typed after Done would be lost when the sheet closes. */}
        <div inert={isSaving}>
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
                options={calendarOptions}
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

            <RepeatRows
              repeat={form.repeat}
              startDate={schedule.startDate}
              canRepeat={form.canRepeat}
              error={errors.repeat?.message}
              onChange={form.changeRepeat}
            />

            <AlertRows
              key={type}
              alerts={alerts}
              passed={passedAlerts}
              notice={alertNotice}
              schedule={schedule}
              repeats={repeats(form)}
              timezone={timezone}
              allDayTime={allDayAlertTime}
              now={now}
              onChange={changeAlerts}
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
                  setPriority(Number(value))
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
        </div>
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
