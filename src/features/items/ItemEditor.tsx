import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { getLocalDate } from '../../../shared/localTime'
import { readNewItemKind, readNewItemQuery } from '../../../shared/newItemTimes'
import { useLayer } from '../../app/layers'
import { useLayout } from '../../app/useLayout'
import { LoadingText } from '../../components/LoadingText'
import { SheetButton, SheetPage } from '../../components/SheetPage'
import type { Category } from '../../data/categories'
import { useIsMoving } from '../../data/itemMoves'
import type { ItemWithDetails } from '../../data/items'
import { useCurrentOccurrence } from '../../data/replacedOccurrences'
import { useCalendarSource } from '../../data/useCalendarSource'
import { getDeviceTimezone } from '../../lib/timezone'
import { useMacFiles } from '../calendar/mac/useMacFiles'
import { ItemForm } from './ItemForm'
import { WaitingItem } from './WaitingItem'
import {
  createDraft,
  describeKeptTexts,
  getDefaultCategory,
  getDefaultTitle,
  readDraft,
  type FormContext,
} from './draft'
import { findOccurrence, getEditedItem } from './occurrence'

interface EditorProps {
  item: ItemWithDetails | null
  /** Of a series, the occurrence to edit, otherwise null */
  occurrenceKey: string | null
  items: readonly ItemWithDetails[] | undefined
  categories: Category[]
  allDayAlertTime: string
  onChangedChange?: ((isChanged: boolean) => void) | undefined
}

function Editor({
  item,
  occurrenceKey,
  items,
  categories,
  allDayAlertTime,
  onChangedChange,
}: EditorProps) {
  const [params] = useSearchParams()
  const layout = useLayout()
  // What was loaded first stays, so that a change from another device is noticed when saving.
  const [version, setVersion] = useState({ item, key: occurrenceKey })
  const [isMarked] = useState(() => item === null && readNewItemQuery(params)?.end != null)
  const [{ context, initial, typed, message, count }, setForm] = useState(() => {
    const start = { typed: {}, message: null as string | null, count: 0 }
    const context: FormContext = {
      now: new Date(),
      timezone: getDeviceTimezone(),
      allDayAlertTime,
    }
    if (item) {
      const edited = getEditedItem(item, occurrenceKey)
      return { ...start, context, initial: readDraft(edited, context) }
    }
    const times = readNewItemQuery(params)
    const day = times?.date ?? getLocalDate(context.now, context.timezone)
    const category = getDefaultCategory(categories, readNewItemKind(params))
    // On a Mac, it is in the calendar at once and needs a name there.
    const title = layout === 'mac' ? getDefaultTitle(category?.kind ?? 'event') : ''
    return { ...start, context, initial: createDraft(category, day, context, times, title) }
  })
  return (
    <ItemForm
      item={version.item}
      occurrenceKey={version.key}
      latest={version.item ? items?.find(({ id }) => id === version.item?.id) : undefined}
      initial={initial}
      context={context}
      categories={categories}
      typed={typed}
      count={count}
      message={message}
      isMarked={isMarked}
      onChangedChange={onChangedChange}
      onLoadNewVersion={(latest, typed, key, isAsked = true) => {
        const next = readDraft(getEditedItem(latest, key), context)
        setVersion({ item: latest, key })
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

interface Opened {
  item: ItemWithDetails
  /** Null for an item without repeats, and undefined when the series does not have the occurrence */
  key: string | null | undefined
}

const openOccurrence = (item: ItemWithDetails, key: string): Opened => ({
  item,
  key: item.rrule === null ? null : findOccurrence(item, key)?.key,
})

interface Props {
  /** Undefined for a new item */
  id: string | undefined
  onChangedChange?: (isChanged: boolean) => void
}

/** Loads what the form needs. Another address needs another one of these. */
export function ItemEditor({ id: givenId, onChangedChange }: Props) {
  const [params] = useSearchParams()
  const { close } = useLayer()
  const layout = useLayout()
  const { files } = useMacFiles(layout === 'mac')
  const isWaiting = layout === 'mac' && !files
  const { items, categories, allDayAlertTime, isLoading, retry } = useCalendarSource()
  const givenKey = params.get('occurrence')
  const { id, key } = useCurrentOccurrence(items, givenId ?? '', givenKey ?? undefined)
  const isMoving = useIsMoving(id)
  /** What the form was opened with. It stays, also when saving gives the occurrence another address. */
  const [first, setFirst] = useState<Opened>()
  const latest = items?.find((other) => other.id === (first?.item.id ?? id))
  const opened = first ?? (latest && !isMoving ? openOccurrence(latest, key) : undefined)
  const item = opened?.item
  if (opened && !first && opened.key !== undefined) setFirst(opened)
  if (categories && allDayAlertTime !== undefined && (givenId === undefined || opened?.key !== undefined)) {
    return (
      <Editor
        item={item ?? null}
        occurrenceKey={opened?.key ?? null}
        items={items}
        categories={categories}
        allDayAlertTime={allDayAlertTime}
        onChangedChange={onChangedChange}
      />
    )
  }
  const newTitle = getDefaultTitle(readNewItemKind(params) ?? 'event')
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
      title={givenId === undefined ? newTitle : 'Edit'}
      start={<SheetButton onClick={close}>Cancel</SheetButton>}
    >
      {text}
    </SheetPage>
  )
}
