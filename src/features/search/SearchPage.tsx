import { CircleX, Search } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { formatFullDate, getAgendaTitle } from '../../../shared/dateNames'
import { getLocalDate } from '../../../shared/localTime'
import { searchItems, type SearchDay } from '../../../shared/search'
import { useLayer } from '../../app/layers'
import { useCalendarData } from '../../data/calendarData'
import type { VisibleItem } from '../../data/visibleItems'
import { isComposing } from '../../lib/composition'
import { getDeviceTimezone } from '../../lib/timezone'
import { useToday } from '../../lib/useToday'
import { ItemRow, UndatedRow } from '../calendar/phone/ItemRow'
import { Notices } from '../calendar/phone/PhoneShell'

const DAYS_PER_PART = 100

const HEADING =
  'sticky top-0 z-[5] flex h-[35px] items-center bg-bg pl-4 text-[16px] font-semibold uppercase after:absolute after:right-0 after:bottom-0 after:left-4 after:hairline-b'

function Days({ days, today }: { days: SearchDay<VisibleItem>[]; today: string }) {
  return days.map(({ date, entries }) => (
    <section key={date} aria-label={formatFullDate(date)} className="relative pb-4">
      <h2 className={`${HEADING} ${date === today ? 'text-accent' : ''}`}>
        {getAgendaTitle(date, today)}
      </h2>
      <ul>
        {entries.map((entry) => (
          <ItemRow key={entry.id} entry={entry} />
        ))}
      </ul>
    </section>
  ))
}

/** Finds items of the visible calendars by their text. */
export function SearchPage() {
  const { close, isTop } = useLayer()
  const { items, isReady } = useCalendarData()
  const timezone = getDeviceTimezone()
  const today = getLocalDate(useToday(), timezone)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(DAYS_PER_PART)
  const input = useRef<HTMLInputElement>(null)
  // Typing stays quick while the results of a long calendar are rendered.
  const deferred = useDeferredValue(query)
  const result = useMemo(
    () => searchItems(items, deferred, today, timezone),
    [items, deferred, today, timezone],
  )

  // Only when it opens, not on the way back from the details.
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
  }, [])

  const upcoming = result?.upcoming.slice(0, limit) ?? []
  const past = result?.past.slice(0, Math.max(0, limit - upcoming.length)) ?? []
  const count = (result?.upcoming.length ?? 0) + (result?.past.length ?? 0)
  const isEmpty = result !== null && count + result.undated.length === 0

  return (
    <div className={`flex h-full flex-col ${query === '' ? '' : 'bg-bg'}`}>
      <header className="hairline-b shrink-0 bg-bar pt-bar-top pr-safe-right pl-safe-left">
        <h1 className="sr-only">Search</h1>
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            // Closes the keyboard.
            input.current?.blur()
          }}
          className="flex h-13 items-center pl-4"
        >
          <div className="relative flex h-11 min-w-0 flex-1 items-center">
            <span aria-hidden className="absolute inset-x-0 h-9 rounded-[10px] bg-control" />
            <Search
              aria-hidden
              size={17}
              strokeWidth={2.2}
              className="pointer-events-none absolute left-2 text-label-2"
            />
            <input
              ref={input}
              type="search"
              aria-label="Search"
              placeholder="Search"
              autoComplete="off"
              autoCorrect="off"
              enterKeyHint="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setLimit(DAYS_PER_PART)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && isTop && !isComposing(event.nativeEvent)) close()
              }}
              className="relative h-11 w-full appearance-none bg-transparent pr-11 pl-[31px] outline-none placeholder:text-label-2 [&::-webkit-search-cancel-button]:hidden"
            />
            {query !== '' && (
              <button
                type="button"
                aria-label="Clear text"
                onClick={() => {
                  setQuery('')
                  input.current?.focus()
                }}
                className="absolute right-0 flex size-11 items-center justify-center text-label-2"
              >
                <CircleX aria-hidden size={18} />
              </button>
            )}
          </div>
          <button type="button" onClick={close} className="press h-11 px-4 text-accent">
            Cancel
          </button>
        </form>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto pr-safe-right pb-safe-bottom pl-safe-left">
        <p
          role="status"
          className={isEmpty && isReady ? 'pt-16 text-center text-[20px] text-label-2' : 'sr-only'}
        >
          {isEmpty && isReady
            ? 'No Results'
            : result && isReady && `${count + result.undated.length} results`}
        </p>
        {result && (
          <>
            <Days days={upcoming} today={today} />
            {result.undated.length > 0 && (
              <section aria-label="No Date" className="relative pb-4">
                <h2 className={HEADING}>No Date</h2>
                <ul>
                  {result.undated.slice(0, limit).map(({ item, occurrence }) => (
                    <UndatedRow key={item.id} item={item} occurrence={occurrence} />
                  ))}
                </ul>
              </section>
            )}
            {past.length > 0 && (
              <h2 className="hairline-b px-4 pt-3 pb-1.5 text-[22px] font-bold">Earlier</h2>
            )}
            <Days days={past} today={today} />
            {(upcoming.length + past.length < count || result.undated.length > limit) && (
              <button
                type="button"
                onClick={() => {
                  setLimit(limit + DAYS_PER_PART)
                }}
                className="flex h-11 w-full items-center justify-center text-accent"
              >
                Show More
              </button>
            )}
          </>
        )}
      </main>
      <div className="bg-bg">
        <Notices />
      </div>
    </div>
  )
}
