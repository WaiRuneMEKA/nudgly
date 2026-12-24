import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { DateRow } from '../../components/FormRows'
import { Group } from '../../components/GroupedList'
import { useAppClient } from '../../data/client'
import { updateSettingsMutation } from '../../data/settings'
import { useCalendarSource } from '../../data/useCalendarSource'

/** The wheel reports every time that it passes. */
const SAVE_DELAY_MS = 800

/** When alerts of all-day items arrive. */
export function AlertTimeSection() {
  const { allDayAlertTime } = useCalendarSource()
  const { mutateAsync } = useMutation(updateSettingsMutation(useAppClient()))
  /** Chosen here and not saved yet */
  const [choice, setChoice] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const waiting = useRef<{ time: string; timer: number } | null>(null)

  const save = useRef(() => {
    const time = waiting.current?.time
    if (time === undefined) return
    window.clearTimeout(waiting.current?.timer)
    waiting.current = null
    mutateAsync({ all_day_alert_time: time })
      .catch(() => {
        // Another choice can be on its way.
        setFailed(waiting.current === null)
      })
      .finally(() => {
        // Another choice can have come meanwhile.
        setChoice((current) => (current === time ? null : current))
      })
  })
  // Also when the page closes first.
  useEffect(() => save.current, [])

  if (allDayAlertTime === undefined) return null
  return (
    <Group
      title="Alerts"
      footer={
        <>
          <p>
            For new alerts of all-day items. Alerts that your items already have keep their time.
          </p>
          <p role="alert" className="text-accent">
            {failed && 'The time could not be saved. Check your connection and try again.'}
          </p>
        </>
      }
    >
      <DateRow
        label="All-Day Alert Time"
        timeLabel="All-Day Alert Time"
        date={null}
        time={choice ?? allDayAlertTime}
        onTimeChange={(time) => {
          setFailed(false)
          setChoice(time)
          window.clearTimeout(waiting.current?.timer)
          waiting.current = {
            time,
            timer: window.setTimeout(() => {
              save.current()
            }, SAVE_DELAY_MS),
          }
          return time
        }}
      />
    </Group>
  )
}
