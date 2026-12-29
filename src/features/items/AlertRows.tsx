import { MAX_ALERTS } from '../../../shared/alertChoices'
import { DateRow, FormGroup, SelectRow } from '../../components/FormRows'
import { Reveal } from '../../components/Reveal'
import type { AlertNoticeState } from '../notifications/useAlertNotice'
import { getAlertRows, type AlertProps } from './alertFields'
import { AlertNoticeResult, AlertNoticeRow, AlertNoticeText } from './AlertNotice'

interface Props extends AlertProps {
  passed: string | null
  notice: AlertNoticeState
}

const TEXT = 'px-4 text-[13px] text-label-2 not-empty:pt-1.5'

/** One row per alert, and one more to add another. Below them is what will not be sent or not arrive. */
export function AlertRows({ passed, notice, ...props }: Props) {
  const rows = getAlertRows(props)
  return (
    <FormGroup
      status={passed}
      result={
        <>
          <AlertNoticeText text={notice.text} className={TEXT} />
          <AlertNoticeResult notice={notice} className={TEXT} />
        </>
      }
    >
      {Array.from({ length: MAX_ALERTS }, (_, index) => {
        const row = rows[index]
        const fixed = row?.fixed
        return (
          <Reveal key={index} isOpen={row !== undefined}>
            {row && (
              <SelectRow
                label={row.title}
                value={row.value}
                options={row.options}
                onChange={row.choose}
              />
            )}
            <Reveal isOpen={fixed != null}>
              {row && fixed && (
                <DateRow
                  label={`${row.title} on`}
                  date={fixed.date}
                  time={fixed.time}
                  onDateChange={(date) => {
                    row.setFixed(date, fixed.time)
                  }}
                  onTimeChange={(time) => row.setFixed(fixed.date, time)}
                />
              )}
            </Reveal>
          </Reveal>
        )
      })}
      <AlertNoticeRow notice={notice} />
    </FormGroup>
  )
}
