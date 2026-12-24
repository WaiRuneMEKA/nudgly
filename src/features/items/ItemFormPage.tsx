import { useState } from 'react'
import { Navigate, useParams, useSearchParams } from 'react-router'
import { getLocalDate } from '../../../shared/localTime'
import { isCalendarDate } from '../../../shared/monthGrid'
import { useLayer } from '../../app/layers'
import { LoadingText } from '../../components/LoadingText'
import { SheetButton, SheetPage } from '../../components/SheetPage'
import type { Category } from '../../data/categories'
import type { ItemWithDetails } from '../../data/items'
import { useCalendarSource } from '../../data/useCalendarSource'
import { getDeviceTimezone } from '../../lib/timezone'
import { getItemPath } from '../calendar/paths'
import { ItemForm } from './ItemForm'
import { createDraft, describeKeptTexts, readDraft, type FormContext } from './draft'

/** An event, because that is what a calendar is for, in the first calendar that shows it. */
function getDefaultCategory(categories: readonly Category[]): Category | undefined {
  const active = categories.filter(({ archived_at }) => archived_at === null)
  const events = active.filter(({ kind }) => kind === 'event')
  return events.find(({ is_visible }) => is_visible) ?? events[0] ?? active[0]
}

interface EditorProps {
  item: ItemWithDetails | null
  categories: Category[]
  allDayAlertTime: string
}

function Editor({ item, categories, allDayAlertTime }: EditorProps) {
  const [params] = useSearchParams()
  // What was loaded first stays, so that a change from another device is noticed when saving.
  const [version, setVersion] = useState(item)
  const [{ context, initial, typed, message, count }, setForm] = useState(() => {
    const start = { typed: {}, message: null as string | null, count: 0 }
    const context: FormContext = {
      now: new Date(),
      timezone: getDeviceTimezone(),
      allDayAlertTime,
    }
    if (item) return { ...start, context, initial: readDraft(item, context) }
    const wanted = params.get('date')
    const day =
      wanted !== null && isCalendarDate(wanted)
        ? wanted
        : getLocalDate(context.now, context.timezone)
    return { ...start, context, initial: createDraft(getDefaultCategory(categories), day, context) }
  })
  return (
    <ItemForm
      key={count}
      item={version}
      initial={initial}
      context={context}
      categories={categories}
      typed={typed}
      message={message}
      onLoadNewVersion={(latest, typed) => {
        const next = readDraft(latest, context)
        setVersion(latest)
        setForm({
          context,
          initial: next,
          typed,
          message: describeKeptTexts(typed, initial, next),
          count: count + 1,
        })
      }}
    />
  )
}

export function ItemFormPage() {
  const { id } = useParams()
  const { close } = useLayer()
  const { items, categories, allDayAlertTime, isLoading, retry } = useCalendarSource()
  const [firstItem, setFirstItem] = useState<ItemWithDetails>()
  const item = firstItem ?? items?.find((other) => other.id === id)
  if (item && !firstItem) setFirstItem(item)

  if (categories && allDayAlertTime !== undefined && (id === undefined || item)) {
    // Series cannot be edited yet.
    if (item && item.rrule !== null) return <Navigate to={getItemPath(item.id)} replace />
    return <Editor item={item ?? null} categories={categories} allDayAlertTime={allDayAlertTime} />
  }
  return (
    <SheetPage
      title={id === undefined ? 'New Event' : 'Edit'}
      start={<SheetButton onClick={close}>Cancel</SheetButton>}
    >
      <LoadingText
        isLoading={isLoading}
        // The item is missing when everything else is there.
        error={
          categories && items && allDayAlertTime !== undefined
            ? 'This item no longer exists.'
            : null
        }
        onRetry={retry}
      />
    </SheetPage>
  )
}
