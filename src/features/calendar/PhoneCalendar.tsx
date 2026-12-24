import { useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import type { LocalDate } from '../../../shared/localTime'
import { useIsLandscape } from '../../app/useLayout'
import { ViewMenu, type ViewOption } from '../../components/ViewMenu'
import {
  AgendaIcon,
  CompactIcon,
  DetailsIcon,
  MonthListIcon,
  MultiDayIcon,
  SingleDayIcon,
  StackedIcon,
} from '../../components/viewIcons'
import { useStoredChoice } from '../../lib/useStoredChoice'
import { getDayPath, getMonthPath } from './paths'
import { AgendaView } from './phone/AgendaView'
import { DayView } from './phone/DayView'
import { MonthList } from './phone/MonthList'
import { MonthScroll, type MonthAnchor } from './phone/MonthScroll'
import type { MonthStyle } from './phone/sizes'
import type { PhoneViewProps } from './phone/types'
import { WeekView } from './phone/WeekView'
import { YearView } from './phone/YearView'

export type CalendarView = 'month' | 'day' | 'year'

const MONTH_VIEWS: readonly ViewOption<MonthStyle>[] = [
  { view: 'compact', label: 'Compact', icon: CompactIcon },
  { view: 'stacked', label: 'Stacked', icon: StackedIcon },
  { view: 'details', label: 'Details', icon: DetailsIcon },
  { view: 'list', label: 'List', icon: MonthListIcon, isApart: true },
]

type DayStyle = 'single' | 'multi' | 'list'

const DAY_VIEWS: readonly ViewOption<DayStyle>[] = [
  { view: 'single', label: 'Single Day', icon: SingleDayIcon },
  { view: 'multi', label: 'Multi Day', icon: MultiDayIcon },
  { view: 'list', label: 'List', icon: AgendaIcon, isApart: true },
]

const getViews = <View extends string>(options: readonly ViewOption<View>[]) =>
  options.map(({ view }) => view)

export function PhoneCalendar({ view, ...props }: PhoneViewProps & { view: CalendarView }) {
  const navigate = useNavigate()
  const isLandscape = useIsLandscape()
  const [monthStyle, setMonthStyle] = useStoredChoice(
    'nudgly-month-view',
    getViews(MONTH_VIEWS),
    'list',
  )
  const [dayStyle, setDayStyle] = useStoredChoice('nudgly-day-view', getViews(DAY_VIEWS), 'single')

  const { key } = useLocation()
  const [chosenAt, setChosenAt] = useState<string>()
  const monthAnchor = useRef<MonthAnchor | null>(null)
  const startsFocused = chosenAt === key

  if (isLandscape) {
    const changeDate = (date: LocalDate) => {
      // A year has no days in its address, so there the week scrolls on its own.
      if (view === 'year') return false
      void navigate(view === 'day' ? getDayPath(date) : getMonthPath(date), {
        replace: true,
      })
      return true
    }
    return <WeekView {...props} onDateChange={changeDate} />
  }

  if (view === 'year') return <YearView {...props} />

  if (view === 'day') {
    const menu = (
      <ViewMenu
        options={DAY_VIEWS}
        selected={dayStyle}
        onSelect={(style) => {
          setDayStyle(style)
          setChosenAt(key)
        }}
        startsFocused={startsFocused}
      />
    )
    return dayStyle === 'list' ? (
      <AgendaView {...props} menu={menu} />
    ) : (
      <DayView key={dayStyle} {...props} menu={menu} dayCount={dayStyle === 'single' ? 1 : 2} />
    )
  }

  const menu = (
    <ViewMenu
      options={MONTH_VIEWS}
      selected={monthStyle}
      onSelect={(style) => {
        setMonthStyle(style)
        setChosenAt(key)
      }}
      startsFocused={startsFocused}
    />
  )
  return monthStyle === 'list' ? (
    <MonthList {...props} menu={menu} />
  ) : (
    <MonthScroll
      key={monthStyle}
      {...props}
      menu={menu}
      style={monthStyle}
      anchorRef={monthAnchor}
    />
  )
}
