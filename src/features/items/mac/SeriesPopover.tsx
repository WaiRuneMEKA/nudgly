import { useMemo, type ReactNode } from 'react'
import { getAlertLabel, sortAlerts } from '../../../../shared/alertChoices'
import { getFirstEntry } from '../../../../shared/calendarDays'
import { getDateLines } from '../../../../shared/dateLines'
import { toWebUrl } from '../../../../shared/webUrl'
import { useLayer } from '../../../app/layers'
import { useCalendarData } from '../../../data/calendarData'
import type { Category } from '../../../data/categories'
import type { VisibleItem } from '../../../data/visibleItems'
import { getDeviceTimezone } from '../../../lib/timezone'
import type { OpenItem } from '../../calendar/mac/openItem'
import { findOccurrence, isDated } from '../occurrence'
import { PRIORITIES } from '../priorities'
import { CircleButton } from './CircleButton'
import { Group, Row } from './fields'
import { ItemView, MessagePopover } from './ItemView'

const Value = ({ children }: { children: ReactNode }) => (
  <span className="min-w-0 px-1 py-0.5 wrap-anywhere">{children}</span>
)

interface Props {
  item: VisibleItem
  category: Category | undefined
  occurrenceKey: string | null
}

/** One occurrence of a series. It can be completed, but not be changed yet. */
export function SeriesPopover({ item, category, occurrenceKey }: Props) {
  const { close } = useLayer()
  const { setCompleted } = useCalendarData()
  const timezone = getDeviceTimezone()
  const occurrence = useMemo(() => findOccurrence(item, occurrenceKey), [item, occurrenceKey])
  const openItem = useMemo((): OpenItem => {
    if (!occurrence || !isDated(occurrence)) {
      return { entryId: null, item: null, days: null, isChanged: false }
    }
    const { entry, first, last } = getFirstEntry(item, occurrence, timezone)
    return { entryId: entry.id, item, days: { first, last }, isChanged: false }
  }, [item, occurrence, timezone])
  if (!occurrence) {
    return (
      <MessagePopover>
        <p className="px-5 pt-10 text-center text-label-2">This item no longer exists.</p>
      </MessagePopover>
    )
  }

  const isTask = item.kind === 'task'
  const isCompleted = occurrence.completedAt !== null
  const url = toWebUrl(item.url)
  const alerts = sortAlerts(item.reminders)
  return (
    <ItemView
      label={isTask ? 'Task Details' : 'Event Details'}
      openItem={openItem}
      onClose={close}
      onCancel={close}
    >
      <Group>
        <div className="flex min-h-[38px] items-center gap-1.5 py-1.5">
          {isTask && (
            <CircleButton
              title={item.title}
              color={item.color}
              isCompleted={isCompleted}
              onChange={(completed) => {
                setCompleted({ itemId: item.id, key: occurrence.key, completed })
              }}
            />
          )}
          <h2
            className={`min-w-0 flex-1 text-[17px] leading-6 font-semibold wrap-anywhere ${isCompleted ? 'text-label-2 line-through' : ''}`}
          >
            {item.title}
          </h2>
        </div>
        {item.location !== '' && (
          <p className="border-t border-mac-line-strong py-2 wrap-anywhere">{item.location}</p>
        )}
      </Group>
      <Group>
        <div className="py-2">
          {getDateLines(item, occurrence, timezone).map((line) => (
            <p key={line} className="leading-5">
              {line}
            </p>
          ))}
        </div>
      </Group>
      <Group>
        <div className="py-1.5 leading-[18px]">
          <Row label="Calendar">
            <span
              aria-hidden
              className="mx-1 size-3 shrink-0 rounded-full"
              style={{ backgroundColor: item.color }}
            />
            <span className="min-w-0 truncate">{category?.name ?? 'Unknown'}</span>
          </Row>
          {alerts.length === 0 && (
            <Row label="Alert">
              <Value>None</Value>
            </Row>
          )}
          {alerts.map((alert, index) => (
            <Row key={index} label="Alert">
              <Value>{getAlertLabel(alert, item.kind, timezone)}</Value>
            </Row>
          ))}
          {item.priority > 0 && (
            <Row label="Priority">
              <Value>{PRIORITIES[item.priority]}</Value>
            </Row>
          )}
          {item.course !== '' && (
            <Row label="Course">
              <Value>{item.course}</Value>
            </Row>
          )}
        </div>
      </Group>
      {(item.url !== '' || item.notes !== '') && (
        <Group>
          <div className="py-2 wrap-anywhere whitespace-pre-wrap">
            {url !== null && (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-accent"
              >
                {item.url}
              </a>
            )}
            {url === null && item.url !== '' && <p>{item.url}</p>}
            {item.notes !== '' && <p>{item.notes}</p>}
          </div>
        </Group>
      )}
      <p className="px-2.5 pt-2.5 text-label-2">Repeating items cannot be changed here yet.</p>
    </ItemView>
  )
}
