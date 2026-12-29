import { ButtonRow } from '../../components/GroupedList'
import { Reveal } from '../../components/Reveal'
import type { AlertNoticeState } from '../notifications/useAlertNotice'
import { pressEnable } from './pressEnable'

/** The row below the alerts for turning notifications on. AlertNoticeText says why. */
export function AlertNoticeRow({ notice }: { notice: AlertNoticeState }) {
  return (
    <Reveal isOpen={notice.canEnable}>
      {notice.canEnable && (
        <ButtonRow
          disabled={notice.isBusy}
          onClick={(event) => {
            pressEnable(notice, event)
          }}
        >
          Enable Notifications
        </ButtonRow>
      )}
    </Reveal>
  )
}

/**
 * Says that the alerts will not arrive. Always mounted, because screen readers only announce changes of known
 * regions. Not atomic, so that they say only what has changed.
 */
export function AlertNoticeText({
  text,
  className,
}: {
  text: AlertNoticeState['text']
  className: string
}) {
  return (
    <p role="status" aria-atomic={false} className={className}>
      {text}
    </p>
  )
}

/** What came out of the button. A region of its own, so that the notice is not said again with it. */
export function AlertNoticeResult({
  notice: { result },
  className,
}: {
  notice: AlertNoticeState
  className: string
}) {
  return (
    <p role="status" className={result?.isOn ? 'sr-only' : className}>
      {result?.text}
    </p>
  )
}
