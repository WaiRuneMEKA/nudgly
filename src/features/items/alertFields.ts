import {
  createAllDayAlert,
  createFixedAlert,
  createRelativeAlert,
  DAY_CHOICES,
  getAlertKey,
  getAlertLabel,
  getAlertTitle,
  MAX_ALERTS,
  MINUTE_CHOICES,
  readFixedAlert,
} from '../../../shared/alertChoices'
import type { Reminder } from '../../../shared/alerts'
import { addDays, getLocalDate, type LocalDate } from '../../../shared/localTime'
import { getScheduleType, type Schedule, type ScheduleType } from '../../../shared/schedule'

const NONE = ''
const FIXED = 'fixed'

/** The usual choices, and the current one when it is another. */
function getChoices(type: ScheduleType, allDayTime: string, current: Reminder | undefined) {
  const usual = {
    timed: MINUTE_CHOICES.map(createRelativeAlert),
    'all-day': DAY_CHOICES.map((days) => createAllDayAlert(days, allDayTime)),
    undated: [],
  }[type]
  if (!current || current.type === 'absolute') return usual
  const key = getAlertKey(current)
  return usual.some((alert) => getAlertKey(alert) === key) ? usual : [...usual, current]
}

export interface AlertProps {
  /** Those that fit the schedule */
  alerts: Reminder[]
  schedule: Schedule
  /** An alert at a fixed time is not offered then. */
  repeats: boolean
  timezone: string
  allDayTime: string
  now: Date
  onChange: (alerts: Reminder[]) => void
}

/** What a form shows for each alert, and for one more to add another. */
export function getAlertRows({
  alerts,
  schedule,
  repeats,
  timezone,
  allDayTime,
  now,
  onChange,
}: AlertProps) {
  const type = getScheduleType(schedule)

  /** Close to the item, and tomorrow for a task without a date */
  const createFixed = () => {
    if (type === 'timed') return createFixedAlert(schedule.startDate, schedule.startTime, timezone)
    const day = type === 'all-day' ? schedule.startDate : addDays(getLocalDate(now, timezone), 1)
    return createFixedAlert(day, allDayTime, timezone)
  }

  const rows: (Reminder | undefined)[] =
    alerts.length < MAX_ALERTS ? [...alerts, undefined] : [...alerts]
  return rows.map((alert, index) => {
    const choices = getChoices(type, allDayTime, alert)
    const replace = (next: Reminder | undefined) => {
      onChange([...alerts.slice(0, index), ...(next ? [next] : []), ...alerts.slice(index + 1)])
    }
    const isFixed = alert?.type === 'absolute'
    const fixed = isFixed ? readFixedAlert(alert, timezone) : null
    return {
      title: getAlertTitle(index),
      value: alert ? (isFixed ? FIXED : getAlertKey(alert)) : NONE,
      options: [
        { value: NONE, label: 'None' },
        ...choices.map((choice) => ({
          value: getAlertKey(choice),
          label: getAlertLabel(choice, schedule.kind, timezone),
        })),
        ...(repeats ? [] : [{ value: FIXED, label: 'On date and time' }]),
      ],
      choose: (value: string) => {
        if (value === FIXED) replace(createFixed())
        else replace(choices.find((choice) => getAlertKey(choice) === value))
      },
      /** The date and time of an alert that has its own */
      fixed,
      /** Returns the time that it became, which is another one when the clocks go forward. */
      setFixed: (date: LocalDate, time: string): string => {
        const next = createFixedAlert(date, time, timezone)
        replace(next)
        return readFixedAlert(next, timezone).time
      },
    }
  })
}
