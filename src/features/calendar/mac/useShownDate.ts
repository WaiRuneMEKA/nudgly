import { createContext, useState } from 'react'
import type { View } from '../../../../shared/calendarViews'
import type { LocalDate } from '../../../../shared/localTime'
import { getDefaultDay, getMonthIndex } from '../../../../shared/monthGrid'
import { getViewPath } from '../paths'
import { getRange } from './gridEntries'
import type { OpenItem } from './openItem'
import type { ShownWeeks } from './useMonthScroll'

/** The month whose days have the full color, see getMonthIndex */
export const ShownMonth = createContext<number | null>(null)

/** What the calendar was asked to show */
interface Target {
  view: View
  date: LocalDate
  /** Rises whenever a month has to go to its first week. What was seen before says nothing any more. */
  request: number
  /** On that day */
  today: LocalDate
}

/**
 * The day that the calendar shows. It can be another one than in the address, which follows later:
 *
 * - An open item takes it along when it is not in sight, and it stays there when the item closes.
 * - A month scrolls freely, and shows the month that takes the most room.
 */
export function useShownDate(
  /** From the address, or the last one */
  ownView: View,
  view: View,
  addressDate: LocalDate,
  openItem: OpenItem | null,
  today: LocalDate,
  /** Shown here before, when the address had not followed yet. It counts only at the start. */
  leftDay: LocalDate | undefined,
) {
  const [moved, setMoved] = useState<{ from: LocalDate; to: LocalDate } | null>(
    leftDay === undefined ? null : { from: addressDate, to: leftDay },
  )
  const [target, setTarget] = useState<Target>({
    view,
    date: leftDay ?? addressDate,
    request: 0,
    today,
  })
  const [weeks, setWeeks] = useState<ShownWeeks | null>(null)
  /** Where the address goes because the calendar is there already. Nothing has to move then. */
  const [following, setFollowing] = useState<LocalDate | null>(null)

  const isMonth = view === 'month'
  const inSight = isMonth && target.view === view && weeks?.request === target.request ? weeks : null
  if (openItem) {
    const { from, to } = inSight ?? getRange(view === 'year' ? 'month' : view, addressDate)
    const { days } = openItem
    const next = days && (days.last < from || days.first > to) ? days.first : null
    const isKnown = moved?.from === addressDate && moved.to === next
    // A month stays where the item is in sight. The others go back.
    if (next !== null ? !isKnown : moved !== null && !isMonth) {
      setMoved(next === null ? null : { from: addressDate, to: next })
    }
  } else if (
    moved &&
    // The address has followed, or it cannot say more: a year stands for all of its days.
    (moved.from !== addressDate ||
      getViewPath(ownView, moved.to) === getViewPath(ownView, addressDate))
  ) {
    setMoved(null)
  }

  const date = moved?.from === addressDate ? moved.to : addressDate
  const hasMoved = target.view !== view || target.date !== date
  if (hasMoved || target.today !== today) {
    // Without a date in the address, midnight changes it. Nobody has asked for that.
    const isNewDay =
      target.today !== today &&
      target.date === target.today &&
      date === today &&
      getMonthIndex(target.date) === getMonthIndex(date)
    const isThere = target.view === view && (date === target.date || date === following || isNewDay)
    setTarget({ view, date, request: target.request + (isThere ? 0 : 1), today })
    if (hasMoved) setFollowing(null)
  } else if (following !== null && following === addressDate) {
    setFollowing(null)
  }
  const isElsewhere = inSight !== null && inSight.month !== getMonthIndex(date)
  return {
    /** For the calendar itself. It does not change while a month is scrolled. */
    target,
    /** For everything around it */
    date: isElsewhere ? getDefaultDay(inSight.month, today) : date,
    isScrolling: inSight?.isSettled === false,
    onShowWeeks: setWeeks,
    /** Before the address gets the shown date */
    onFollow: setFollowing,
    /** To the first week of the month, also when that is the same one */
    goToMonth: () => {
      setTarget((now) => ({ ...now, request: now.request + 1 }))
    },
  }
}
