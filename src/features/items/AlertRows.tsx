import { MAX_ALERTS } from '../../../shared/alertChoices'
import { DateRow, FormGroup, SelectRow } from '../../components/FormRows'
import { Reveal } from '../../components/Reveal'
import { getAlertRows, type AlertProps } from './alertFields'

/** One row per alert, and one more to add another. Below them is what will not be sent. */
export function AlertRows({ passed, ...props }: AlertProps & { passed: string | null }) {
  const rows = getAlertRows(props)
  return (
    <FormGroup status={passed}>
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
    </FormGroup>
  )
}
