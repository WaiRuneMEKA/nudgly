import { useMutation } from '@tanstack/react-query'
import { ChevronLeft } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { getAlertLabel, getAlertTitle, sortAlerts } from '../../../shared/alertChoices'
import { getFirstEntry } from '../../../shared/calendarDays'
import { getDateLines } from '../../../shared/dateLines'
import { getDayLabel, getMonthLabel } from '../../../shared/dateNames'
import { getLocalDate, isLocalDate } from '../../../shared/localTime'
import {
  getOccurrencesByDate,
  getUndatedOccurrence,
  type DatedOccurrence,
  type Occurrence,
} from '../../../shared/recurrence'
import { toWebUrl } from '../../../shared/webUrl'
import { useBelow, useLayer } from '../../app/layers'
import { ActionSheet } from '../../components/ActionSheet'
import { LayerLink } from '../../components/LayerLink'
import { LoadingText } from '../../components/LoadingText'
import { NoticeBar } from '../../components/NoticeBar'
import { useAppClient } from '../../data/client'
import { ConflictError, NotFoundError } from '../../data/errors'
import { setItemDeletedMutation, type ItemWithDetails } from '../../data/items'
import { useCalendarSource } from '../../data/useCalendarSource'
import { getVisibleItem, type VisibleItem } from '../../data/visibleItems'
import { useNotices } from '../../lib/notices'
import { getDeviceTimezone } from '../../lib/timezone'
import { useToday } from '../../lib/useToday'
import { getMonthPath } from '../calendar/paths'
import { CompletionButton } from '../calendar/phone/CompletionButton'
import { CalendarDot } from './CalendarDot'
import { DayPreview } from './DayPreview'
import { PRIORITIES } from './priorities'

/** Without a key, a series is opened at its first occurrence. */
function findOccurrence(item: ItemWithDetails, key: string | null): Occurrence | undefined {
  const undated = getUndatedOccurrence(item, item.states)
  if (undated) return undated
  const isDate = item.rrule !== null && key !== null && isLocalDate(key)
  if (isDate) return getOccurrencesByDate(item, item.states, key, key)[0]
  const first = item.start_date ?? getLocalDate(new Date(item.start_at ?? 0), item.timezone)
  return getOccurrencesByDate(item, item.states, first, first)[0]
}

const isDated = (occurrence: Occurrence): occurrence is DatedOccurrence => occurrence.time !== null

function ValueRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-4 py-2 pr-[17px]">
      <dt className="shrink-0">{label}</dt>
      <dd className="flex min-w-0 items-center text-right text-label-2">{children}</dd>
    </div>
  )
}

function TextRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="py-3.5 pr-4">
      <dt>{label}</dt>
      <dd className="pt-0.5 wrap-anywhere whitespace-pre-wrap text-label-2">{children}</dd>
    </div>
  )
}

function Details({
  item,
  occurrence,
  categoryName,
}: {
  item: VisibleItem
  occurrence: Occurrence
  categoryName: string
}) {
  const timezone = getDeviceTimezone()
  const isCompleted = occurrence.completedAt !== null
  const day = useMemo(
    () => (isDated(occurrence) ? getFirstEntry(item, occurrence, timezone) : null),
    [item, occurrence, timezone],
  )
  const url = toWebUrl(item.url)
  const alerts = sortAlerts(item.reminders)
  return (
    <>
      <div className={`flex pr-4 pt-2 ${item.kind === 'task' ? 'pl-[21px]' : 'pl-4'}`}>
        {item.kind === 'task' && (
          // The button is higher than the first line of the title.
          <span className="-my-2 pr-0.5">
            <CompletionButton item={item} occurrence={occurrence} />
          </span>
        )}
        <h2
          className={`min-w-0 flex-1 text-[22px] leading-7 font-bold wrap-anywhere ${isCompleted ? 'text-label-2 line-through' : ''}`}
        >
          {item.title}
        </h2>
      </div>
      <div className="px-4 pt-[14.5px] text-[15px] leading-[22px] text-label-2">
        {getDateLines(item, occurrence, timezone).map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      {day && occurrence.time?.allDay === false && (
        <div className="px-4 pt-[22px]">
          <DayPreview entry={day.entry} date={day.first} timezone={timezone} />
        </div>
      )}
      <dl className="mt-[27px] ml-4 hairline-t hairline-b row-lines [--row-inset:0px]">
        <ValueRow label="Calendar">
          <CalendarDot color={item.color} />
          <span className="min-w-0 truncate">{categoryName}</span>
        </ValueRow>
        {alerts.length === 0 && <ValueRow label="Alert">None</ValueRow>}
        {alerts.map((alert, index) => (
          <ValueRow key={index} label={getAlertTitle(index)}>
            {getAlertLabel(alert, item.kind, timezone)}
          </ValueRow>
        ))}
        {item.course !== '' && (
          <ValueRow label="Course">
            <span className="min-w-0 wrap-anywhere">{item.course}</span>
          </ValueRow>
        )}
        {item.priority > 0 && <ValueRow label="Priority">{PRIORITIES[item.priority]}</ValueRow>}
        {item.location !== '' && <TextRow label="Location">{item.location}</TextRow>}
        {item.url !== '' && (
          <TextRow label="URL">
            {url === null ? (
              item.url
            ) : (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="-my-2.5 inline-block min-h-11 min-w-11 py-2.5 text-accent"
              >
                {item.url}
              </a>
            )}
          </TextRow>
        )}
        {item.notes !== '' && <TextRow label="Notes">{item.notes}</TextRow>}
      </dl>
    </>
  )
}

const BACK = 'press -ml-0.5 flex h-11 items-center pr-3 text-accent'

/** Everything about one item, or about one occurrence of a series. */
export function ItemDetailsPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { close } = useLayer()
  const below = useBelow()
  const notices = useNotices()
  const today = getLocalDate(useToday(), getDeviceTimezone())
  const { items, categories, isLoading, retry } = useCalendarSource()
  const { mutateAsync: setDeleted } = useMutation(setItemDeletedMutation(useAppClient()))
  const [isAsking, setIsAsking] = useState(false)
  /** Stays on the screen until the page is gone. */
  const [deleting, setDeleting] = useState<ItemWithDetails | null>(null)

  const stored = deleting ?? items?.find((other) => other.id === id)
  const item = useMemo(
    () => (stored && categories ? getVisibleItem(stored, categories) : null),
    [stored, categories],
  )
  const key = params.get('occurrence')
  const occurrence = useMemo(() => (item ? findOccurrence(item, key) : undefined), [item, key])
  const category = categories?.find((other) => other.id === item?.category_id)
  const kind = item?.kind === 'task' ? 'Task' : 'Event'

  let date = today
  if (item && occurrence && isDated(occurrence)) {
    date = getFirstEntry(item, occurrence, getDeviceTimezone()).first
  }
  const belowDay = below?.match(/^\/day\/(.+)/)?.[1]
  let label = getMonthLabel(date, today)
  if (below === '/search') label = 'Search'
  // The day that was open, or the one next to it where the item is.
  else if (belowDay !== undefined) label = getDayLabel(belowDay > date ? belowDay : date, today)
  const backContent = (
    <>
      <ChevronLeft aria-hidden size={33} strokeWidth={1.9} />
      {label}
    </>
  )

  async function deleteItem(target: ItemWithDetails) {
    setIsAsking(false)
    setDeleting(target)
    try {
      const deleted = await setDeleted({ item: target, deleted: true })
      const undo = async () => {
        try {
          await setDeleted({ item: deleted, deleted: false })
        } catch {
          notices.show({
            text: `The ${target.kind} could not be restored.`,
            action: { label: 'Retry', onPress: () => void undo() },
          })
        }
      }
      notices.show({
        text: 'Deleted',
        action: { label: 'Undo', onPress: () => void undo() },
        lastsMs: 10_000,
      })
      // Something else can be open by now, such as an item from a notification.
      if (!close()) setDeleting(null)
    } catch (error) {
      setDeleting(null)
      let text = `The ${target.kind} could not be deleted.`
      if (error instanceof ConflictError) {
        text = `The ${target.kind} was changed on another device. Look at it before you delete it.`
      } else if (error instanceof NotFoundError) text = `The ${target.kind} was already deleted.`
      notices.show({ text, action: { label: 'OK' } })
    }
  }

  const canChange = item?.rrule === null
  return (
    <div className="relative flex h-full flex-col bg-bg pr-safe-right pl-safe-left">
      <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center pt-bar-top">
        <div className="justify-self-start">
          {below === undefined ? (
            <Link to={getMonthPath(date)} className={BACK}>
              {backContent}
            </Link>
          ) : (
            <button type="button" onClick={close} className={BACK}>
              {backContent}
            </button>
          )}
        </div>
        <h1 className="font-semibold">{item ? `${kind} Details` : 'Details'}</h1>
        {canChange && (
          <LayerLink
            to={`/items/${item.id}/edit`}
            className="press flex h-11 min-w-11 items-center justify-self-end px-4 text-accent"
          >
            Edit
          </LayerLink>
        )}
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto pb-8">
        {item && occurrence ? (
          <Details
            item={item}
            occurrence={occurrence}
            categoryName={`${category?.name ?? 'Unknown'}${category?.archived_at ? ' (Archived)' : ''}`}
          />
        ) : (
          <LoadingText
            isLoading={isLoading}
            error={items && categories ? 'This item no longer exists.' : null}
            onRetry={retry}
          />
        )}
      </main>
      <footer className="shrink-0 pb-safe-bottom">
        <NoticeBar />
        {canChange && occurrence && (
          <button
            type="button"
            disabled={deleting !== null}
            onClick={() => {
              setIsAsking(true)
            }}
            className="press mx-auto flex h-11 items-center px-4 text-accent disabled:text-label-3"
          >
            Delete {kind}
          </button>
        )}
      </footer>
      {isAsking && item && (
        <ActionSheet
          message={`Are you sure you want to delete this ${item.kind}?`}
          actions={[
            { label: `Delete ${kind}`, isDestructive: true, onPress: () => void deleteItem(item) },
          ]}
          onCancel={() => {
            setIsAsking(false)
          }}
        />
      )}
    </div>
  )
}
