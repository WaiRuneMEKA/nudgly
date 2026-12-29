import type { MouseEvent } from 'react'
import type { AlertNoticeState } from '../notifications/useAlertNotice'

/** Calls enable() while the click is still being handled. */
export function pressEnable(
  notice: AlertNoticeState,
  { currentTarget }: MouseEvent<HTMLButtonElement>,
) {
  const { form } = currentTarget
  notice.enable(
    currentTarget,
    () =>
      form?.querySelector<HTMLElement>('select[aria-label="Alert"]') ??
      // On a Mac, the alerts can still be behind the line with the date.
      form?.querySelector<HTMLElement>('button[aria-expanded]') ??
      null,
  )
}
