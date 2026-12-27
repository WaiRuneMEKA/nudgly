import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { View } from '../../../../shared/calendarViews'
import type { LocalDate } from '../../../../shared/localTime'
import { NoticeLine } from '../../../components/NoticeBar'
import { useWaitingUpdate } from '../../../lib/updaterContext'
import { Notices } from '../phone/PhoneShell'
import { useChosenCalendar } from './chosenCalendar'
import { Sidebar } from './Sidebar'
import { SidebarButton, Toolbar } from './Toolbar'
import { useHeldKeys } from './useHeldKeys'
import { useMacFiles } from './useMacFiles'
import { useSidebar } from './useSidebar'

const getName = (element: Element) => element.getAttribute('aria-label') ?? element.textContent

/** What had the focus in the frame of the last page, and how far its calendars were scrolled */
let left: { name: string | null; scrollTop: number } | null = null

/** The frame of the next page looks the same, but its elements are other ones. */
function useSameFrame() {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const findList = () => element.querySelector('#sidebar ul')
    const findButtons = () => [
      ...element.querySelectorAll<HTMLElement>(
        ':is([data-toolbar], #sidebar) :is(a, button), [aria-label=Sidebar]',
      ),
    ]
    if (left) {
      const { name, scrollTop } = left
      findList()?.scrollTo({ top: scrollTop, behavior: 'instant' })
      if (name !== null && document.activeElement === document.body) {
        findButtons()
          .find((button) => getName(button) === name)
          ?.focus({ preventScroll: true })
      }
    }
    return () => {
      const focused = findButtons().find((button) => button === document.activeElement)
      const next = {
        name: focused ? getName(focused) : null,
        scrollTop: findList()?.scrollTop ?? 0,
      }
      left = next
      // Only for a page that comes at once
      queueMicrotask(() => {
        if (left === next) left = null
      })
    }
  }, [])
  return root
}

/** Says that the files for a Mac did not load, for the calendar and for an open item. */
function FilesNotice() {
  // The pages load them.
  const { hasFailed, canRetry, retry } = useMacFiles(false)
  const update = useWaitingUpdate()
  if (!hasFailed) return null
  return (
    <NoticeLine
      text="The calendar could not be loaded."
      // The service worker of the old version would give a reloaded page the same files again.
      action={update ? 'Update' : canRetry ? 'Retry' : 'Reload'}
      onAction={
        update ??
        (canRetry
          ? retry
          : () => {
              window.location.reload()
            })
      }
    />
  )
}

interface Props {
  /** Null while Tasks shows */
  view: View | null
  /** The day that the calendar shows, or showed last */
  date: LocalDate
  today: LocalDate
  /** The form for a new item */
  addPath: string
  onSelectView: (view: View) => void
  onSelectDate: (date: LocalDate) => void
  /** Messages lie on top of the page and do not change its height. */
  hasNoticesOnTop: boolean
  children: ReactNode
}

/** What the calendar and Tasks have around them on a Mac: the sidebar, the toolbar and the messages. */
export function MacShell(props: Props) {
  const { view, date, today, addPath, onSelectView, onSelectDate, hasNoticesOnTop, children } = props
  const root = useSameFrame()
  const sidebar = useSidebar()
  const { chosen, choose } = useChosenCalendar()
  useHeldKeys()
  return (
    <div
      ref={root}
      data-layout="mac"
      className="relative flex h-full bg-mac-weekday pr-safe-right pb-safe-bottom pl-safe-left text-[13px]"
    >
      <SidebarButton isOpen={sidebar.isOpen} onToggle={sidebar.toggle} />
      {sidebar.isOpen && (
        <Sidebar
          date={date}
          today={today}
          onSelectDate={onSelectDate}
          chosenId={chosen?.id ?? null}
          onChoose={choose}
        />
      )}

      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="@container relative flex min-h-0 flex-1 flex-col pt-safe-top">
          <Toolbar
            view={view}
            addPath={addPath}
            isSidebarOpen={sidebar.isOpen}
            onSelectView={onSelectView}
          />
          {children}
        </div>
        {/* On top of a month, whose weeks would all be drawn again for another height. */}
        <div
          className={`z-20 bg-mac-weekday ${hasNoticesOnTop ? 'absolute inset-x-0 bottom-0' : 'relative'}`}
        >
          <FilesNotice />
          <Notices />
        </div>
      </div>
    </div>
  )
}
