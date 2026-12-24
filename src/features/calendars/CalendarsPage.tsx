import { useMutation } from '@tanstack/react-query'
import { Check, ChevronDown, Info } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { getContrast } from '../../../shared/itemColors'
import { useLayer, useSheetPages } from '../../app/layers'
import { Group, LinkRow } from '../../components/GroupedList'
import { Reveal } from '../../components/Reveal'
import { LoadingText } from '../../components/LoadingText'
import { NoticeBar } from '../../components/NoticeBar'
import { SheetButton, SheetPage } from '../../components/SheetPage'
import { setCategoriesVisibleMutation, type Category } from '../../data/categories'
import { useAppClient } from '../../data/client'
import { SAVE_FAILED } from '../../data/errors'
import { useCalendarSource } from '../../data/useCalendarSource'
import { useNotices } from '../../lib/notices'

interface ListProps {
  title: string
  categories: Category[]
  onChange: (categories: Category[], isVisible: boolean) => void
}

function CalendarList({ title, categories, onChange }: ListProps) {
  const [isOpen, setIsOpen] = useState(true)
  const { state } = useSheetPages()
  return (
    <section aria-label={title} className="mb-[18px]">
      <h2>
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => {
            setIsOpen(!isOpen)
          }}
          className="flex h-[47px] w-full items-center justify-between pr-3 pb-[7px] pl-[3px] text-[20px] font-semibold"
        >
          {title}
          <ChevronDown
            aria-hidden
            size={22}
            strokeWidth={2.5}
            className={`text-accent transition-transform duration-300 ${isOpen ? '' : '-rotate-90'}`}
          />
        </button>
      </h2>
      <Reveal isOpen={isOpen}>
        <ul className="row-lines overflow-hidden rounded-[10px] bg-bg-row [--row-inset:56px]">
          {categories.map((category) => {
            const { id, name, color, is_visible } = category
            return (
              <li key={id} className="flex h-[52px] items-center">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={is_visible}
                  onClick={() => {
                    onChange([category], !is_visible)
                  }}
                  className="press-row flex h-full min-w-0 flex-1 items-center gap-[17px] pl-[17px] text-left"
                >
                  <span
                    aria-hidden
                    className={`flex size-[22px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors duration-200 ${getContrast(color, '#FFFFFF') < 3 ? 'text-check-dark' : 'text-check-light'}`}
                    style={{
                      // A white calendar has an edge on a white row.
                      borderColor: `color-mix(in srgb, ${color}, var(--label) 12%)`,
                      backgroundColor: is_visible ? color : undefined,
                    }}
                  >
                    {is_visible && <Check size={14} strokeWidth={2.6} />}
                  </span>
                  <span className="truncate">{name}</span>
                </button>
                <Link
                  to={`/calendars/${id}`}
                  state={state}
                  aria-label={`Edit ${name}`}
                  className="press flex h-full w-[56px] shrink-0 items-center justify-center text-accent"
                >
                  <Info aria-hidden size={24} strokeWidth={1.6} />
                </Link>
              </li>
            )
          })}
        </ul>
      </Reveal>
    </section>
  )
}

/** Which calendars are shown, and the way to their editor and to Settings. */
export function CalendarsPage() {
  const { close } = useLayer()
  const { state } = useSheetPages()
  const notices = useNotices()
  const { categories, isLoading, retry } = useCalendarSource()
  const { mutateAsync } = useMutation(setCategoriesVisibleMutation(useAppClient()))
  const active = categories?.filter(({ archived_at }) => archived_at === null) ?? []
  const archived = categories?.filter(({ archived_at }) => archived_at !== null) ?? []
  const showsSome = categories?.some(({ is_visible }) => is_visible) ?? false

  const change = (changed: Category[], isVisible: boolean) => {
    // The callbacks of mutate() would only report the last of several taps.
    mutateAsync({ ids: changed.map(({ id }) => id), isVisible }).catch(() => {
      notices.show(SAVE_FAILED)
    })
  }

  return (
    <SheetPage
      title="Calendars"
      end={
        <SheetButton isMain onClick={close}>
          Done
        </SheetButton>
      }
      bottom={
        <>
          <NoticeBar />
          <div className="flex justify-between">
            <Link
              to="/calendars/new"
              state={state}
              className="flex h-[50px] items-center px-4 pt-1 text-accent"
            >
              Add Calendar
            </Link>
            <button
              type="button"
              disabled={!categories?.length}
              onClick={() => {
                if (categories) change(categories, !showsSome)
              }}
              className="h-[50px] px-4 pt-1 text-accent disabled:text-label-3"
            >
              {showsSome ? 'Hide All' : 'Show All'}
            </button>
          </div>
        </>
      }
    >
      {categories ? (
        <div className="-mt-[11px]">
          <CalendarList title="Calendars" categories={active} onChange={change} />
          {archived.length > 0 && (
            <CalendarList title="Archived" categories={archived} onChange={change} />
          )}
          <Group>
            <LinkRow to="/settings" state={state}>
              Settings
            </LinkRow>
          </Group>
        </div>
      ) : (
        <LoadingText isLoading={isLoading} error={null} onRetry={retry} />
      )}
    </SheetPage>
  )
}
