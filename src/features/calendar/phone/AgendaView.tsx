import { useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { getDayEntries } from '../../../../shared/calendarDays'
import {
  formatFullDate,
  formatMonthAndYear,
  getAgendaTitle,
  getDayTitle,
  getMonthLabel,
} from '../../../../shared/dateNames'
import { addDays } from '../../../../shared/localTime'
import { clampDate, FIRST_DATE, findIndexAt, LAST_DATE } from '../../../../shared/monthGrid'
import { useCalendarData } from '../../../data/calendarData'
import { useScrollIndex } from '../../../lib/useScrollIndex'
import { useWindowHeight } from '../../../lib/useWindowSize'
import { getDayPath, getMonthPath } from '../paths'
import { ItemRow } from './ItemRow'
import { PhoneShell } from './PhoneShell'
import { getRowHeight, ROW_HEIGHT } from './sizes'
import { TopBar } from './TopBar'
import type { PhoneViewProps, WithMenu } from './types'

const HEADING_HEIGHT = 35
const SECTION_GAP = 25
const EARLIER_HEIGHT = 44
/** Days with items are read in parts, because a series can go on forever. */
const DAYS_BEFORE = 180
const DAYS_PER_PART = 365
const SPARE_SECTIONS = 5

/** Every day with items, below each other. Only those near the screen are rendered. */
export function AgendaView({ date, today, timezone, menu }: PhoneViewProps & WithMenu) {
  const navigate = useNavigate()
  const { key } = useLocation()
  const { items, isReady } = useCalendarData()
  const scroller = useRef<HTMLDivElement>(null)
  const screenHeight = useWindowHeight()

  const [range, setRange] = useState(() => ({ from: date, to: date }))
  // Also after going to a day far away, with Today or with the back button.
  if (date < range.from || date > range.to || range.from === range.to) {
    setRange({
      from: clampDate(addDays(date, -DAYS_BEFORE)),
      to: clampDate(addDays(date, DAYS_PER_PART)),
    })
  }

  const { sections, offsets } = useMemo(() => {
    const entries = new Map(getDayEntries(items, { ...range, timezone }))
    // Today is there also without items.
    if (today >= range.from && today <= range.to && !entries.has(today)) entries.set(today, [])
    const sections = [...entries]
      .map(([day, list]) => ({ day, entries: list }))
      .sort((a, b) => (a.day < b.day ? -1 : 1))
    const offsets = [EARLIER_HEIGHT]
    for (const section of sections) {
      const rows = section.entries.reduce((sum, entry) => sum + getRowHeight(entry), 0)
      offsets.push(
        (offsets.at(-1) ?? 0) + HEADING_HEIGHT + (rows > 0 ? rows : ROW_HEIGHT) + SECTION_GAP,
      )
    }
    return { sections, offsets }
  }, [items, range, timezone, today])

  const next = sections.findIndex(({ day }) => day >= date)
  const target = Math.max(0, next === -1 ? sections.length - 1 : next)

  const index = useScrollIndex({
    scroller,
    axis: 'y',
    getIndex: (position) => findIndexAt(offsets, position),
    getPosition: (section) => offsets[section] ?? 0,
    target,
    request: key,
    layout: offsets,
    onSettle(section) {
      if (section >= sections.length - SPARE_SECTIONS * 2 && range.to < LAST_DATE) {
        setRange({ ...range, to: clampDate(addDays(range.to, DAYS_PER_PART)) })
      }
      const day = sections[section]?.day
      if (day === undefined || section === target) return false
      void navigate(getDayPath(day), { replace: true })
      return true
    },
  })

  const isShown = (section: number) =>
    [index, target].some(
      (center) =>
        section >= center - SPARE_SECTIONS &&
        (offsets[section] ?? 0) < (offsets[center] ?? 0) + screenHeight * 2,
    )
  const topDay = sections[index]?.day ?? date
  // The day that was asked for can always be at the top, also when little comes after it.
  const height = Math.max(offsets.at(-1) ?? 0, (offsets[target] ?? 0) + screenHeight)

  return (
    <PhoneShell
      place={{ view: 'day', style: 'list', date: topDay }}
      onToday={() => {
        void navigate(getDayPath(today), { replace: true })
      }}
    >
      <div ref={scroller} className="no-scrollbar h-full overflow-y-auto" data-scroller>
        <header className="sticky top-0 z-10 bg-bar pt-bar-top backdrop-blur-xl">
          <h1 className="sr-only">{getDayTitle(topDay)}</h1>
          <TopBar
            back={{
              to: getMonthPath(topDay),
              label: getMonthLabel(topDay, today),
              name: formatMonthAndYear(topDay),
            }}
            menu={menu}
            date={topDay}
          />
        </header>
        <main className="relative" style={{ height, overflowAnchor: 'none' }}>
          {isReady && range.from > FIRST_DATE && (
            <button
              type="button"
              onClick={() => {
                setRange({
                  ...range,
                  from: clampDate(addDays(range.from, -DAYS_PER_PART)),
                })
              }}
              className="flex h-11 w-full items-center justify-center text-[15px] text-accent"
            >
              Show Earlier
            </button>
          )}
          {isReady &&
            sections.map(
              ({ day, entries }, section) =>
                isShown(section) && (
                  <section
                    key={day}
                    data-part={section >= target ? 'day' : undefined}
                    aria-label={formatFullDate(day)}
                    className="absolute inset-x-0"
                    style={{
                      top: offsets[section],
                      height: (offsets[section + 1] ?? 0) - (offsets[section] ?? 0),
                    }}
                  >
                    <h2
                      className={`sticky top-[calc(var(--bar-top)+44px)] z-[5] flex items-center pl-4 text-[16px] font-semibold uppercase after:absolute after:right-0 after:bottom-0 after:left-4 after:hairline-b ${day === today ? 'text-accent' : ''} ${section === index ? 'bg-bar backdrop-blur-xl' : 'bg-bg'}`}
                      style={{ height: HEADING_HEIGHT }}
                    >
                      {getAgendaTitle(day, today)}
                    </h2>
                    {entries.length > 0 ? (
                      <ul>
                        {entries.map((entry) => (
                          <ItemRow key={entry.id} entry={entry} />
                        ))}
                      </ul>
                    ) : (
                      <p className="flex h-12 items-center pl-5 text-label-2">No Events</p>
                    )}
                  </section>
                ),
            )}
        </main>
      </div>
    </PhoneShell>
  )
}
