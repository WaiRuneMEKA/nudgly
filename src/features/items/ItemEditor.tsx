import { useMemo, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { getLocalDate } from '../../../shared/localTime'
import { readNewItemQuery } from '../../../shared/newItemTimes'
import { useLayer } from '../../app/layers'
import { useLayout } from '../../app/useLayout'
import { LoadingText } from '../../components/LoadingText'
import { SheetButton, SheetPage } from '../../components/SheetPage'
import type { Category } from '../../data/categories'
import { useIsMoving } from '../../data/itemMoves'
import type { ItemWithDetails } from '../../data/items'
import { useCalendarSource } from '../../data/useCalendarSource'
import { getVisibleItem } from '../../data/visibleItems'
import { getDeviceTimezone } from '../../lib/timezone'
import { useMacFiles } from '../calendar/mac/useMacFiles'
import { getItemPath } from '../calendar/paths'
import { ItemForm } from './ItemForm'
import { WaitingItem } from './WaitingItem'
import {
  createDraft,
  describeKeptTexts,
  getDefaultTitle,
  readDraft,
  type FormContext,
} from './draft'

/** An event, because that is what a calendar is for, in the first calendar that shows it. */
function getDefaultCategory(categories: readonly Category[]): Category | undefined {
  const active = categories.filter(({ archived_at }) => archived_at === null)
  const events = active.filter(({ kind }) => kind === 'event')
  return events.find(({ is_visible }) => is_visible) ?? events[0] ?? active[0]
}

interface EditorProps {
  item: ItemWithDetails | null
  latest: ItemWithDetails | undefined
  categories: Category[]
  allDayAlertTime: string
  onChangedChange?: ((isChanged: boolean) => void) | undefined
}

function Editor({ item, latest, categories, allDayAlertTime, onChangedChange }: EditorProps) {
  const [params] = useSearchParams()
  const layout = useLayout()
  // What was loaded first stays, so that a change from another device is noticed when saving.
  const [version, setVersion] = useState(item)
  const [isMarked] = useState(() => item === null && readNewItemQuery(params)?.end != null)
  const [{ context, initial, typed, message, count }, setForm] = useState(() => {
    const start = { typed: {}, message: null as string | null, count: 0 }
    const context: FormContext = {
      now: new Date(),
      timezone: getDeviceTimezone(),
      allDayAlertTime,
    }
    if (item) return { ...start, context, initial: readDraft(item, context) }
    const times = readNewItemQuery(params)
    const day = times?.date ?? getLocalDate(context.now, context.timezone)
    const category = getDefaultCategory(categories)
    // On a Mac, it is in the calendar at once and needs a name there.
    const title = layout === 'mac' ? getDefaultTitle(category?.kind ?? 'event') : ''
    return { ...start, context, initial: createDraft(category, day, context, times, title) }
  })
  return (
    <ItemForm
      item={version}
      latest={latest}
      initial={initial}
      context={context}
      categories={categories}
      typed={typed}
      count={count}
      message={message}
      isMarked={isMarked}
      onChangedChange={onChangedChange}
      onLoadNewVersion={(latest, typed, isAsked = true) => {
        const next = readDraft(latest, context)
        setVersion(latest)
        setForm({
          context,
          initial: next,
          typed,
          message: isAsked ? describeKeptTexts(typed, initial, next) : null,
          count: count + 1,
        })
      }}
    />
  )
}

interface Props {
  /** Undefined for a new item */
  id: string | undefined
  onChangedChange?: (isChanged: boolean) => void
}

/** Loads what the form needs. On a Mac, it also shows a series, which cannot be edited yet. */
export function ItemEditor({ id, onChangedChange }: Props) {
  const [params] = useSearchParams()
  const { close } = useLayer()
  const layout = useLayout()
  const { files } = useMacFiles(layout === 'mac')
  const isWaiting = layout === 'mac' && !files
  const { items, categories, allDayAlertTime, isLoading, retry } = useCalendarSource()
  const isMoving = useIsMoving(id)
  const [firstItem, setFirstItem] = useState<ItemWithDetails>()
  const latest = items?.find((other) => other.id === id)
  const item = firstItem ?? (isMoving ? undefined : latest)
  if (item && !firstItem) setFirstItem(item)
  const series = item?.rrule == null ? undefined : (latest ?? item)
  const visibleSeries = useMemo(
    () => series && categories && getVisibleItem(series, categories),
    [series, categories],
  )

  if (visibleSeries && item) {
    if (layout === 'phone') return <Navigate to={getItemPath(item.id)} replace />
    if (!files) return <WaitingItem onCancel={close} />
    return (
      <files.SeriesPopover
        item={visibleSeries}
        category={categories?.find(({ id }) => id === item.category_id)}
        occurrenceKey={params.get('occurrence')}
      />
    )
  }
  if (categories && allDayAlertTime !== undefined && (id === undefined || item)) {
    return (
      <Editor
        item={item ?? null}
        latest={latest}
        categories={categories}
        allDayAlertTime={allDayAlertTime}
        onChangedChange={onChangedChange}
      />
    )
  }
  const text = (
    <LoadingText
      isLoading={isLoading || isMoving}
      // The item is missing when everything else is there.
      error={
        categories && items && allDayAlertTime !== undefined ? 'This item no longer exists.' : null
      }
      onRetry={retry}
    />
  )
  if (isWaiting) return <WaitingItem onCancel={close} />
  if (files && layout === 'mac') return <files.MessagePopover>{text}</files.MessagePopover>
  return (
    <SheetPage
      title={id === undefined ? 'New Event' : 'Edit'}
      start={<SheetButton onClick={close}>Cancel</SheetButton>}
    >
      {text}
    </SheetPage>
  )
}
