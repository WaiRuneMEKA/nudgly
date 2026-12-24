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
import { addDays, getLocalDate } from '../../../shared/localTime'
import { getScheduleType, type Schedule, type ScheduleType } from '../../../shared/schedule'
import { Reveal } from '../../components/Reveal'
import { DateRow, FormGroup, SelectRow } from '../../components/FormRows'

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

interface Props {
  /** Those that fit the schedule */
  alerts: Reminder[]
  schedule: Schedule
  timezone: string
  allDayTime: string
  now: Date
  onChange: (alerts: Reminder[]) => void
}

/** One row per alert, and one more to add another. */
export function AlertRows({ alerts, schedule, timezone, allDayTime, now, onChange }: Props) {
  const type = getScheduleType(schedule)

  /** Close to the item, and tomorrow for a task without a date */
  const createFixed = () => {
    if (type === 'timed') return createFixedAlert(schedule.startDate, schedule.startTime, timezone)
    const day = type === 'all-day' ? schedule.startDate : addDays(getLocalDate(now, timezone), 1)
    return createFixedAlert(day, allDayTime, timezone)
  }

  const rows: (Reminder | undefined)[] =
    alerts.length < MAX_ALERTS ? [...alerts, undefined] : [...alerts]
  return (
    <FormGroup>
      {Array.from({ length: MAX_ALERTS }, (_, index) => {
        const alert = rows[index]
        const title = getAlertTitle(index)
        const choices = getChoices(type, allDayTime, alert)
        const replace = (next: Reminder | undefined) => {
          onChange([...alerts.slice(0, index), ...(next ? [next] : []), ...alerts.slice(index + 1)])
        }
        const isFixed = alert?.type === 'absolute'
        const fixed = isFixed ? readFixedAlert(alert, timezone) : null
        return (
          <Reveal key={index} isOpen={index < rows.length}>
            <SelectRow
              label={title}
              value={alert ? (isFixed ? FIXED : getAlertKey(alert)) : NONE}
              options={[
                { value: NONE, label: 'None' },
                ...choices.map((choice) => ({
                  value: getAlertKey(choice),
                  label: getAlertLabel(choice, schedule.kind, timezone),
                })),
                { value: FIXED, label: 'On date and time' },
              ]}
              onChange={(value) => {
                if (value === FIXED) replace(createFixed())
                else replace(choices.find((choice) => getAlertKey(choice) === value))
              }}
            />
            <Reveal isOpen={fixed !== null}>
              {fixed && (
                <DateRow
                  label={`${title} on`}
                  date={fixed.date}
                  time={fixed.time}
                  onDateChange={(date) => {
                    replace(createFixedAlert(date, fixed.time, timezone))
                  }}
                  onTimeChange={(time) => {
                    const next = createFixedAlert(fixed.date, time, timezone)
                    replace(next)
                    return readFixedAlert(next, timezone).time
                  }}
                />
              )}
            </Reveal>
          </Reveal>
        )
      })}
    </FormGroup>
  )
}
