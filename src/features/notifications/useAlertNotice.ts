import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { getDeviceKind } from '../../lib/device'
import { canEnable, describeAlertNotice, getAlertNotice, type NoticeFacts } from './alertNotice'
import { ENABLE_MESSAGES } from './enableMessages'
import { usePushDevice } from './pushContext'
import type { EnableResult } from './pushDevice'
import type { PushState } from './pushState'

export interface AlertNoticeState {
  /** Says that the alerts of the form will not arrive, or null. In parts, see describeAlertNotice(). */
  text: readonly string[] | null
  canEnable: boolean
  isBusy: boolean
  /** The outcome of the button. "isOn" is for screen readers only, because the text above goes away. */
  result: { text: string; isOn: boolean } | null
  /**
   * Must be called directly in the click handler of the button. When the button is gone afterwards, the
   * focus goes to what "findNext" returns.
   */
  enable: (button: HTMLElement, findNext: () => HTMLElement | null) => void
}

const canHaveFocus = (element: HTMLElement) =>
  element.isConnected && !element.closest('[inert], [data-ghost]')

/** Whether the alerts of a form that are still to come will reach the user. Asks nobody without any. */
export function useAlertNotice(alertCount: number): AlertNoticeState {
  const push = usePushDevice()
  /** Null until known */
  const [facts, setFacts] = useState<NoticeFacts | null>(null)
  const [outcome, setOutcome] = useState<EnableResult | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const isEnabling = useRef(false)
  const lastCheck = useRef(0)

  const hasAlerts = alertCount > 0
  // The permission can change in the settings of the system, so look again when the app comes back.
  useEffect(() => {
    if (!hasAlerts) return
    let isStopped = false
    const check = async () => {
      // The end of enabling looks again itself.
      if (document.visibilityState !== 'visible' || isEnabling.current) return
      const current = ++lastCheck.current
      const state = await push.getState()
      const devices = state.kind === 'on' ? null : await push.listDevices()
      if (isStopped || current !== lastCheck.current) return
      const isMobile = getDeviceKind() !== 'desktop'
      setFacts({ state, devices, isMobile, wasTurnedOff: push.wasTurnedOff() })
    }
    const handleChange = () => void check()
    handleChange()
    document.addEventListener('visibilitychange', handleChange)
    return () => {
      isStopped = true
      document.removeEventListener('visibilitychange', handleChange)
    }
  }, [push, hasAlerts])

  const finish = async (
    enabling: Promise<EnableResult>,
    button: HTMLElement,
    findNext: () => HTMLElement | null,
    hasRing: boolean,
  ) => {
    const answer = await enabling
    const found = await push.getState()
    isEnabling.current = false
    // The answer to saving can have been lost. Only the server knows it then.
    const isOn = found.kind === 'on' && (answer === 'enabled' || found.isVerified)
    const state: PushState =
      found.kind === 'on' && !isOn ? { kind: 'broken', reason: 'not-saved' } : found
    // A button that is disabled or goes away loses the focus. Nothing else may lose it here. Asked before the
    // change, because a popover takes the lost focus itself.
    const { activeElement } = document
    const isLost = !activeElement || activeElement === document.body || activeElement === button
    flushSync(() => {
      setIsBusy(false)
      setOutcome(isOn ? 'enabled' : answer === 'enabled' ? 'failed' : answer)
      // The other devices are the same as before.
      setFacts((before) => before && { ...before, state, wasTurnedOff: push.wasTurnedOff() })
    })
    if (!isLost) return
    const next = canHaveFocus(button) ? button : findNext()
    // After a tap, Chrome would draw a ring around it.
    next?.focus({ preventScroll: true, ...(!hasRing && { focusVisible: false }) })
  }

  const notice = facts && hasAlerts ? getAlertNotice(facts) : null
  // An outcome from before does not fit any more when that has changed since.
  const isCurrent =
    outcome !== null &&
    (outcome === 'enabled') === (notice === null) &&
    // The notice says it itself then.
    notice?.kind !== 'blocked'
  return {
    text: notice && describeAlertNotice(notice, alertCount),
    canEnable: notice !== null && canEnable(notice),
    isBusy,
    result:
      isCurrent && !isBusy
        ? { text: ENABLE_MESSAGES[outcome], isOn: outcome === 'enabled' }
        : null,
    enable: (button, findNext) => {
      if (isEnabling.current) return
      // Must stay the first call: iOS only asks for permission directly in a tap.
      const enabling = push.enable()
      const hasRing = button.matches(':focus-visible')
      isEnabling.current = true
      lastCheck.current++
      setIsBusy(true)
      void finish(enabling, button, findNext, hasRing)
    },
  }
}
