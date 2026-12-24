import { useMemo } from 'react'
import { getDayEntries, type DayEntry } from '../../../shared/calendarDays'
import { formatMinutes } from '../../../shared/dateNames'
import type { LocalDate } from '../../../shared/localTime'
import { layoutTimeline } from '../../../shared/timelineLayout'
import { useCalendarData } from '../../data/calendarData'
import type { VisibleItem } from '../../data/visibleItems'
import { TimelineBlock } from '../calendar/phone/TimelineBlock'

// In CSS pixels, measured on iOS 18.
const HOUR_HEIGHT = 40
const HEIGHT = 157
const EDGE = 15.5
const MIN_BLOCK_HEIGHT = 20
const SHOWN_HOURS = 4

interface Props {
  /** The open item, on its first day */
  entry: DayEntry<VisibleItem>
  date: LocalDate
  timezone: string
}

/** The hours around an item, with the items beside it. */
export function DayPreview({ entry, date, timezone }: Props) {
  const { items } = useCalendarData()
  const entries = useMemo(() => {
    const day = getDayEntries(items, { from: date, to: date, timezone }).get(date) ?? []
    // Its own calendar can be hidden.
    const others = day.filter(({ id, isAllDay }) => id !== entry.id && !isAllDay)
    return [entry, ...others].sort((a, b) => a.start - b.start)
  }, [items, date, timezone, entry])

  const first = Math.max(0, Math.min(Math.floor(entry.start / 60) - 1, 24 - SHOWN_HOURS + 1))
  const getTop = (minutes: number) => EDGE + ((minutes - first * 60) / 60) * HOUR_HEIGHT
  const spans = entries.map(({ start, end }) => ({
    start,
    end: Math.max(end ?? 0, start + (MIN_BLOCK_HEIGHT / HOUR_HEIGHT) * 60),
  }))
  const places = layoutTimeline(spans)

  return (
    <div
      aria-hidden
      className="relative overflow-hidden rounded-[5px] border-[0.5px] border-separator bg-preview"
      style={{ height: HEIGHT }}
    >
      {Array.from({ length: SHOWN_HOURS }, (_, number) => first + number).map((hour) => (
        <div key={hour} className="absolute inset-x-0" style={{ top: getTop(hour * 60) }}>
          <span className="absolute right-[calc(100%-42.5px)] -translate-y-1/2 pb-[3px] text-[11.5px] leading-4 text-label-2 tabular-nums">
            {formatMinutes(hour * 60)}
          </span>
          <span className="absolute right-0 left-12 hairline-t" />
        </div>
      ))}
      <ul className="absolute inset-y-0 right-[2px] left-[54px]">
        {entries.map((other, index) => {
          const span = spans[index]
          const place = places[index]
          return (
            span &&
            place && (
              <TimelineBlock
                key={other.id}
                entry={other}
                place={place}
                fontSize={11.5}
                top={getTop(span.start) + 1.5}
                height={((span.end - span.start) / 60) * HOUR_HEIGHT - 2.5}
                look={other === entry ? 'strong' : 'plain'}
              />
            )
          )
        })}
      </ul>
    </div>
  )
}
