import { ChevronLeft } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { getAlertLabel, getAlertTitle, sortAlerts } from '../../../shared/alertChoices'
import { getFirstEntry } from '../../../shared/calendarDays'
import { getDateLines } from '../../../shared/dateLines'
import { getDayLabel, getMonthLabel } from '../../../shared/dateNames'
import { getLocalDate } from '../../../shared/localTime'
import { SINGLE_KEY, type Occurrence } from '../../../shared/recurrence'
import { toWebUrl } from '../../../shared/webUrl'
import { useBelow, useLayer } from '../../app/layers'
import { useLayout } from '../../app/useLayout'
import { ActionSheet } from '../../components/ActionSheet'
import { LayerLink } from '../../components/LayerLink'
import { LoadingText } from '../../components/LoadingText'
import { NoticeBar } from '../../components/NoticeBar'
import type { ItemWithDetails } from '../../data/items'
import type { Scope } from '../../data/occurrences'
import { useCurrentOccurrence } from '../../data/replacedOccurrences'
import { useCalendarSource } from '../../data/useCalendarSource'
import { useDeleteItem, useDeleteOccurrence } from '../../data/useDeleteItem'
import { getVisibleItem, type VisibleItem } from '../../data/visibleItems'
import { getDeviceTimezone } from '../../lib/timezone'
import { useToday } from '../../lib/useToday'
import { getEditPath, getItemPath, getMonthPath } from '../calendar/paths'
import { CompletionButton } from '../calendar/phone/CompletionButton'
import { CalendarDot } from './CalendarDot'
import { DayPreview } from './DayPreview'
import { ItemEditor } from './ItemEditor'
import { findOccurrence, isDated } from './occurrence'
import { PRIORITIES } from './priorities'
import { useScopeQuestion } from './useScopeQuestion'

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

/** Everything about one item, or about one occurrence of a series, as a page of a phone. */
function ItemDetails() {
  const { id: givenId = '' } = useParams()
  const [params] = useSearchParams()
  const { close, isTop } = useLayer()
  const navigate = useNavigate()
  const location = useLocation()
  const state: unknown = location.state
  const below = useBelow()
  const today = getLocalDate(useToday(), getDeviceTimezone())
  const { items, categories, isLoading, retry } = useCalendarSource()
  const deleteItem = useDeleteItem()
  const deleteOccurrence = useDeleteOccurrence()
  const { askDeleteScope, question } = useScopeQuestion()
  /** The version that the user saw when the question to delete it opened */
  const [asked, setAsked] = useState<VisibleItem | null>(null)
  /** Stays on the screen until the page is gone. */
  const [deleting, setDeleting] = useState<{ item: ItemWithDetails; key: string } | null>(null)

  // The occurrence can have moved to another item or date while this was open.
  const givenKey = params.get('occurrence') ?? undefined
  const current = useCurrentOccurrence(items, givenId, givenKey)
  const { id } = current
  const key = deleting?.key ?? current.key
  const stored = deleting?.item ?? items?.find((other) => other.id === id)
  const item = useMemo(
    () => (stored && categories ? getVisibleItem(stored, categories) : null),
    [stored, categories],
  )
  const occurrence = useMemo(() => (item ? findOccurrence(item, key) : undefined), [item, key])
  // The address follows, for a reload or another layout. Going back leads to the same page as before.
  const isReplaced = id !== givenId || current.key !== (givenKey ?? SINGLE_KEY)
  const canFollow = isTop && isReplaced && occurrence !== undefined && !deleting
  useEffect(() => {
    if (canFollow) void navigate(getItemPath(id, key), { replace: true, state })
  }, [canFollow, navigate, id, key, state])
  const category = categories?.find((other) => other.id === item?.category_id)
  const kind = item?.kind === 'task' ? 'Task' : 'Event'

  let date = today
  if (item && occurrence && isDated(occurrence)) {
    date = getFirstEntry(item, occurrence, getDeviceTimezone()).first
  }
  const belowDay = below?.match(/^\/day\/(.+)/)?.[1]
  let label = getMonthLabel(date, today)
  if (below === '/search') label = 'Search'
  else if (below === '/tasks') label = 'Tasks'
  // Another item, when this one was opened from its notification.
  else if (below?.startsWith('/items/')) label = 'Details'
  // The day that was open, or the one next to it where the item is.
  else if (belowDay !== undefined) label = getDayLabel(belowDay > date ? belowDay : date, today)
  const backContent = (
    <>
      <ChevronLeft aria-hidden size={33} strokeWidth={1.9} />
      {label}
    </>
  )

  async function remove(target: ItemWithDetails, key: string, scope: Scope | null) {
    setDeleting({ item: target, key })
    const isDeleted = await (scope ? deleteOccurrence(target, key, scope) : deleteItem(target))
    // Something else can be open by now, such as an item from a notification.
    if (!isDeleted || !close()) setDeleting(null)
  }

  async function requestDelete(target: VisibleItem, key: string, button: HTMLElement) {
    if (target.rrule === null) {
      setAsked(target)
      return
    }
    const scope = await askDeleteScope(target.kind)
    if (scope) await remove(target, key, scope)
    else button.focus({ preventScroll: true })
  }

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
        {item && occurrence && (
          <LayerLink
            to={getEditPath(item.id, occurrence.key)}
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
        {item && occurrence && (
          <button
            type="button"
            disabled={deleting !== null}
            onClick={(event) => {
              void requestDelete(item, occurrence.key, event.currentTarget)
            }}
            className="press mx-auto flex h-11 items-center px-4 text-accent disabled:text-label-3"
          >
            Delete {kind}
          </button>
        )}
      </footer>
      {question}
      {asked && asked.id === item?.id && (
        <ActionSheet
          message={`Are you sure you want to delete this ${asked.kind}?`}
          actions={[
            {
              label: `Delete ${asked.kind === 'task' ? 'Task' : 'Event'}`,
              isDestructive: true,
              onPress() {
                setAsked(null)
                void remove(asked, SINGLE_KEY, null)
              },
            },
          ]}
          onCancel={() => {
            setAsked(null)
          }}
        />
      )}
    </div>
  )
}

/** On a Mac, the details can be changed right there. */
export function ItemDetailsPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const layout = useLayout()
  // Another day of the same series is another form.
  const address = `${id} ${params.get('occurrence')}`
  /** What has changes, which stay in the form when the window gets narrow. */
  const [changed, setChanged] = useState<string>()
  const handleChanged = useCallback(
    (isChanged: boolean) => {
      setChanged(isChanged ? address : undefined)
    },
    [address],
  )
  if (layout === 'phone' && changed !== address) return <ItemDetails />
  return (
    <div className={`h-full ${layout === 'phone' ? 'bg-bg-grouped pt-safe-top' : ''}`}>
      <ItemEditor key={address} id={id} onChangedChange={handleChanged} />
    </div>
  )
}
