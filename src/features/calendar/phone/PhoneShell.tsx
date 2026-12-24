import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { LayerLink } from '../../../components/LayerLink'
import { NoticeBar, NoticeLine } from '../../../components/NoticeBar'
import { useCalendarData } from '../../../data/calendarData'

/** Says that something did not load or save, or that loading takes long. */
export function Notices() {
  const data = useCalendarData()
  return (
    <>
      <NoticeBar />
      <div role="status">
        {data.loadFailed ? (
          <NoticeLine
            text={
              data.isReady
                ? 'The calendar could not be updated.'
                : 'The calendar could not be loaded.'
            }
            action="Retry"
            onAction={data.retryLoading}
          />
        ) : (
          !data.isReady && (
            <p className="hairline-b flex min-h-11 animate-appear-late items-center justify-center text-[13px] text-label-2">
              Loading…
            </p>
          )
        )}
      </div>
    </>
  )
}

/** A calendar page in portrait. The content scrolls under the bar at the bottom. */
export function PhoneShell({ onToday, children }: { onToday: () => void; children: ReactNode }) {
  return (
    <div data-layout="phone" className="relative flex h-full flex-col overflow-hidden bg-bg">
      {children}
      <div className="hairline-t absolute inset-x-0 bottom-0 z-20 bg-bar pr-safe-right pb-safe-bottom pl-safe-left backdrop-blur-xl">
        <Notices />
        <nav aria-label="Calendar" className="grid h-[49px] grid-cols-3 pt-[5px] text-accent">
          <button
            type="button"
            onClick={onToday}
            className="-mt-[5px] h-[49px] justify-self-start px-[17px] pt-[5px]"
          >
            Today
          </button>
          <LayerLink
            to="/calendars"
            className="-mt-[5px] flex h-[49px] items-center justify-self-center px-4 pt-[5px]"
          >
            Calendars
          </LayerLink>
          <Link
            to="/tasks"
            className="-mt-[5px] flex h-[49px] items-center justify-self-end px-[17px] pt-[5px]"
          >
            Tasks
          </Link>
        </nav>
      </div>
    </div>
  )
}
