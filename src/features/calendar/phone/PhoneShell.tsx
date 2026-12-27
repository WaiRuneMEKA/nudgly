import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { LayerLink } from '../../../components/LayerLink'
import { NoticeBar, NoticeLine } from '../../../components/NoticeBar'
import { Reveal } from '../../../components/Reveal'
import { useCalendarData } from '../../../data/calendarData'
import { isShownByBrowser } from '../../../lib/browserTransition'
import { TasksLabel } from '../../tasks/TasksLabel'
import { playCalendar, rememberCalendar, type CalendarPlace } from './calendarMotion'

/** Says that something did not load or save, or that loading takes long. */
export function Notices() {
  const data = useCalendarData()
  return (
    <>
      <NoticeBar />
      <div role="status">
        <Reveal isOpen={data.loadFailed}>
          <NoticeLine
            text={
              data.isReady
                ? 'The calendar could not be updated.'
                : 'The calendar could not be loaded.'
            }
            action="Retry"
            onAction={data.retryLoading}
          />
        </Reveal>
        {!data.loadFailed && !data.isReady && (
          <p className="hairline-b flex min-h-11 animate-appear-late items-center justify-center text-[13px] text-label-2">
            Loading…
          </p>
        )}
      </div>
    </>
  )
}

interface Props {
  /** What the page shows, for the way to the next one */
  place: CalendarPlace
  onToday: () => void
  children: ReactNode
}

/** A calendar page in portrait. The content scrolls under the bar at the bottom. */
export function PhoneShell({ place, onToday, children }: Props) {
  const { key } = useLocation()
  const root = useRef<HTMLDivElement>(null)
  const under = useRef<HTMLDivElement>(null)
  const over = useRef<HTMLDivElement>(null)
  const latestPlace = useRef(place)
  const firstKey = useRef(key)
  useLayoutEffect(() => {
    latestPlace.current = place
  })
  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    if (under.current && over.current && !isShownByBrowser(firstKey.current)) {
      playCalendar(element, latestPlace.current, under.current, over.current)
    }
    return () => {
      rememberCalendar(element, latestPlace.current)
    }
  }, [])

  return (
    <div
      ref={root}
      data-layout="phone"
      className="relative flex h-full flex-col overflow-hidden bg-bg"
    >
      {children}
      <div ref={under} className="pointer-events-none absolute inset-0 z-[5]" />
      <div ref={over} className="pointer-events-none absolute inset-0 z-[15]" />
      <div
        data-part="bottom"
        className="hairline-t absolute inset-x-0 bottom-0 z-20 bg-bar pr-safe-right pb-safe-bottom pl-safe-left backdrop-blur-xl"
      >
        <Notices />
        <nav aria-label="Calendar" className="grid h-[49px] grid-cols-3 pt-[5px] text-accent">
          <button
            type="button"
            onClick={onToday}
            className="press -mt-[5px] h-[49px] justify-self-start px-[17px] pt-[5px]"
          >
            Today
          </button>
          <LayerLink
            to="/calendars"
            className="press -mt-[5px] flex h-[49px] items-center justify-self-center px-4 pt-[5px]"
          >
            Calendars
          </LayerLink>
          <LayerLink
            to="/tasks"
            className="press -mt-[5px] flex h-[49px] items-center justify-self-end px-[17px] pt-[5px]"
          >
            {/* Up to the text in the middle */}
            <TasksLabel place="before" className="max-w-[calc(50vw-113px)]" />
          </LayerLink>
        </nav>
      </div>
    </div>
  )
}
