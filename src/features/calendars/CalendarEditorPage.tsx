import { useMutation } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useRef, useState } from 'react'
import { useParams } from 'react-router'
import {
  createRelativeAlert,
  getAlertLabel,
  getAlertTitle,
  MAX_ALERTS,
  MINUTE_CHOICES,
} from '../../../shared/alertChoices'
import { getContrast } from '../../../shared/itemColors'
import { countCharacters } from '../../../shared/webUrl'
import { useSheetPages } from '../../app/layers'
import { ActionSheet } from '../../components/ActionSheet'
import { FormGroup, SelectRow, TextField } from '../../components/FormRows'
import { ButtonRow } from '../../components/GroupedList'
import { LoadingText } from '../../components/LoadingText'
import { SheetBackButton, SheetButton, SheetPage } from '../../components/SheetPage'
import {
  createCategoryMutation,
  deleteCategoryMutation,
  updateCategoryMutation,
  type Category,
} from '../../data/categories'
import { useAppClient } from '../../data/client'
import { DataError } from '../../data/errors'
import { useCalendarSource } from '../../data/useCalendarSource'
import { isComposing } from '../../lib/composition'
import { useDiscardGuard } from '../../lib/useDiscardGuard'
import { CALENDAR_COLORS } from './colors'

type Values = Pick<Category, 'name' | 'color' | 'kind' | 'default_minutes_before'>

const NEW_CALENDAR: Values = {
  name: '',
  color: '#007AFF',
  kind: 'event',
  default_minutes_before: [],
}

const MAX_NAME = 50
/** Items still belong to the calendar, also ones that were deleted. */
const FOREIGN_KEY_VIOLATION = '23503'
const PARENT = '/calendars'

function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const custom = CALENDAR_COLORS.every(([, color]) => color !== value.toUpperCase())
  return (
    <FormGroup>
      <div role="group" aria-label="Color" className="grid grid-cols-6 justify-items-center p-1.5">
        {CALENDAR_COLORS.map(([name, color]) => (
          <button
            key={color}
            type="button"
            aria-label={name}
            aria-pressed={color === value.toUpperCase()}
            onClick={() => {
              onChange(color)
            }}
            className="flex size-11 items-center justify-center"
          >
            <span
              className={`flex size-8 items-center justify-center rounded-full ${getContrast(color, '#FFFFFF') < 3 ? 'text-check-dark' : 'text-check-light'}`}
              style={{ backgroundColor: color }}
            >
              {color === value.toUpperCase() && <Check aria-hidden size={18} strokeWidth={3} />}
            </span>
          </button>
        ))}
      </div>
      <label className="relative flex h-[52px] items-center justify-between px-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent">
        Custom Color
        <span
          aria-hidden
          className={`size-7 rounded-full border-2 border-bg-row ${custom ? 'ring-2 ring-accent' : 'ring-1 ring-separator'}`}
          style={{ backgroundColor: value }}
        />
        <input
          type="color"
          value={value}
          onChange={(event) => {
            onChange(event.target.value.toUpperCase())
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
    </FormGroup>
  )
}

interface DefaultAlertsProps {
  minutes: number[]
  kind: Category['kind']
  allDayAlertTime: string
  onChange: (minutes: number[]) => void
}

function DefaultAlerts({ minutes, kind, allDayAlertTime, onChange }: DefaultAlertsProps) {
  const rows = minutes.length < MAX_ALERTS ? [...minutes, null] : minutes
  const time = allDayAlertTime.replace(/^0/, '')
  return (
    <FormGroup
      footer={`New items start with these alerts. All-day items get them at ${time}, on the same day or whole days before.`}
    >
      {rows.map((current, index) => {
        const choices = [...new Set([...MINUTE_CHOICES, ...(current === null ? [] : [current])])]
        return (
          <SelectRow
            key={index}
            label={index === 0 ? 'Default Alert' : getAlertTitle(index)}
            value={current === null ? '' : String(current)}
            options={[
              { value: '', label: 'None' },
              ...choices.map((choice) => ({
                value: String(choice),
                label: getAlertLabel(createRelativeAlert(choice), kind, 'UTC'),
              })),
            ]}
            onChange={(value) => {
              const next = value === '' ? [] : [Number(value)]
              onChange([
                ...new Set([...minutes.slice(0, index), ...next, ...minutes.slice(index + 1)]),
              ])
            }}
          />
        )
      })}
    </FormGroup>
  )
}

interface EditorProps {
  /** Null for a new calendar */
  category: Category | null
  /** How many items the calendar has, without deleted ones */
  itemCount: number
  sortOrder: number
  allDayAlertTime: string
}

function Editor({ category, itemCount, sortOrder, allDayAlertTime }: EditorProps) {
  const client = useAppClient()
  const { goBack } = useSheetPages()
  const [initial] = useState<Values>(category ?? NEW_CALENDAR)
  const [values, setValues] = useState(initial)
  const create = useMutation(createCategoryMutation(client))
  const update = useMutation(updateCategoryMutation(client))
  const remove = useMutation(deleteCategoryMutation(client))
  const [message, setMessage] = useState('')
  const [question, setQuestion] = useState<'delete' | 'archive' | null>(null)
  const isBusy = useRef(false)
  const isPending = create.isPending || update.isPending || remove.isPending

  const change = (next: Partial<Values>) => {
    setMessage('')
    setValues({ ...values, ...next })
  }
  const name = values.name.trim()
  const isTooLong = countCharacters(name) > MAX_NAME
  // Only what changed, because another device can have changed the rest.
  const changes: Partial<Values> = {
    ...(name !== initial.name && { name }),
    ...(values.color !== initial.color && { color: values.color }),
    ...(values.kind !== initial.kind && { kind: values.kind }),
    ...(values.default_minutes_before.join() !== initial.default_minutes_before.join() && {
      default_minutes_before: values.default_minutes_before,
    }),
  }
  const isDirty = Object.keys(changes).length > 0
  const guard = useDiscardGuard(isDirty, () => {
    goBack(PARENT)
  })

  async function run(action: Promise<unknown>, onRefused?: () => void) {
    if (isBusy.current) return
    isBusy.current = true
    setMessage('')
    setQuestion(null)
    try {
      await action
      guard.leave()
    } catch (error) {
      const code = error instanceof DataError ? error.code : null
      if (code === FOREIGN_KEY_VIOLATION && onRefused) onRefused()
      else {
        setMessage(
          code === ''
            ? 'The calendar could not be saved. Check your connection and try again.'
            : 'The calendar could not be saved.',
        )
      }
    }
    isBusy.current = false
  }

  const save = () => {
    if (!category) {
      void run(create.mutateAsync({ ...values, name, sort_order: sortOrder }))
    } else if (isDirty) {
      void run(update.mutateAsync({ id: category.id, ...changes }), () => {
        setMessage('The type cannot change, because this calendar still has deleted items.')
      })
    } else guard.leave()
  }

  const isArchived = category !== null && category.archived_at !== null
  const items = itemCount === 1 ? '1 item' : `${itemCount} items`
  return (
    <form
      noValidate
      className="h-full"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <SheetPage
        title={category ? 'Edit Calendar' : 'Add Calendar'}
        start={<SheetButton onClick={guard.requestLeave}>Cancel</SheetButton>}
        end={
          <SheetButton type="submit" isMain disabled={name === '' || isTooLong || isPending}>
            Done
          </SheetButton>
        }
        message={
          <div role="alert">
            {message && (
              <p className="hairline-b hairline-t bg-bg-row px-4 py-3 text-[15px]">{message}</p>
            )}
          </div>
        }
      >
        <FormGroup
          footer={
            isTooLong && (
              <span role="alert" className="text-accent">
                The name can have at most {MAX_NAME} characters.
              </span>
            )
          }
        >
          <TextField
            label="Name"
            placeholder="Calendar Name"
            value={values.name}
            onChange={(event) => {
              change({ name: event.target.value })
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || isComposing(event.nativeEvent)) return
              event.preventDefault()
              event.currentTarget.blur()
            }}
          />
        </FormGroup>

        <ColorPicker
          value={values.color}
          onChange={(color) => {
            change({ color })
          }}
        />

        <FormGroup
          footer={
            itemCount > 0
              ? 'The type can only change while the calendar has no items.'
              : 'Tasks have a due date and can be completed. Events have a start and an end.'
          }
        >
          <SelectRow
            label="Type"
            value={values.kind}
            disabled={itemCount > 0}
            options={[
              { value: 'event', label: 'Event' },
              { value: 'task', label: 'Task' },
            ]}
            onChange={(kind) => {
              change({ kind: kind === 'task' ? 'task' : 'event' })
            }}
          />
        </FormGroup>

        <DefaultAlerts
          minutes={values.default_minutes_before}
          kind={values.kind}
          allDayAlertTime={allDayAlertTime}
          onChange={(default_minutes_before) => {
            change({ default_minutes_before })
          }}
        />

        {category && (
          <FormGroup
            footer={isArchived && 'An archived calendar keeps its items, but cannot get new ones.'}
          >
            {isArchived && (
              <ButtonRow
                disabled={isPending}
                onClick={() => {
                  void run(update.mutateAsync({ id: category.id, ...changes, archived_at: null }))
                }}
              >
                Restore Calendar
              </ButtonRow>
            )}
            <ButtonRow
              disabled={isPending}
              onClick={() => {
                if (itemCount === 0) setQuestion('delete')
                else if (isArchived) {
                  setMessage(`This calendar still has ${items}, so it cannot be deleted.`)
                } else setQuestion('archive')
              }}
            >
              Delete Calendar
            </ButtonRow>
          </FormGroup>
        )}
      </SheetPage>

      {category && question === 'delete' && (
        <ActionSheet
          message={`Are you sure you want to delete “${category.name}”?`}
          actions={[
            {
              label: 'Delete Calendar',
              isDestructive: true,
              onPress: () => {
                void run(remove.mutateAsync(category.id), () => {
                  if (isArchived) {
                    setMessage('This calendar still has deleted items, so it cannot be deleted.')
                  } else setQuestion('archive')
                })
              },
            },
          ]}
          onCancel={() => {
            setQuestion(null)
          }}
        />
      )}
      {category && question === 'archive' && (
        <ActionSheet
          message={`“${category.name}” still has ${itemCount > 0 ? items : 'deleted items'}, so it cannot be deleted. You can archive it instead: its items stay in your calendar, but new ones cannot be added.`}
          actions={[
            {
              label: 'Archive Calendar',
              onPress: () => {
                void run(
                  update.mutateAsync({ id: category.id, archived_at: new Date().toISOString() }),
                )
              },
            },
          ]}
          onCancel={() => {
            setQuestion(null)
          }}
        />
      )}
      {guard.isAsking && (
        <ActionSheet
          message="Are you sure you want to discard your changes?"
          actions={[{ label: 'Discard Changes', isDestructive: true, onPress: guard.discard }]}
          cancelLabel="Keep Editing"
          onCancel={guard.keep}
        />
      )}
    </form>
  )
}

export function CalendarEditorPage() {
  const { id } = useParams()
  const { goBack } = useSheetPages()
  const { items, categories, allDayAlertTime, isLoading, retry } = useCalendarSource()
  const [firstCategory, setFirstCategory] = useState<Category>()
  // Stays while it is being deleted.
  const category = firstCategory ?? categories?.find((other) => other.id === id)
  if (category && !firstCategory) setFirstCategory(category)

  if (items && categories && allDayAlertTime !== undefined && (id === undefined || category)) {
    return (
      <Editor
        category={category ?? null}
        itemCount={items.filter(({ category_id }) => category_id === id).length}
        sortOrder={Math.max(-1, ...categories.map(({ sort_order }) => sort_order)) + 1}
        allDayAlertTime={allDayAlertTime}
      />
    )
  }
  return (
    <SheetPage
      title="Calendar"
      start={
        <SheetBackButton
          label="Calendars"
          onClick={() => {
            goBack(PARENT)
          }}
        />
      }
    >
      <LoadingText
        isLoading={isLoading}
        error={
          items && categories && allDayAlertTime !== undefined
            ? 'This calendar no longer exists.'
            : null
        }
        onRetry={retry}
      />
    </SheetPage>
  )
}
