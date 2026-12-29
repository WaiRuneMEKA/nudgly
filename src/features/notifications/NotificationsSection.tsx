import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ButtonRow, Group, TextRow } from '../../components/GroupedList'
import { getDeviceKind } from '../../lib/device'
import { DeviceList } from './DeviceList'
import { ENABLE_MESSAGES } from './enableMessages'
import type { PushDevice, RegisteredDevice, TestResult } from './pushDevice'
import type { PushState } from './pushState'

const BROKEN_REASONS = {
  'no-subscription': 'This device is no longer registered for notifications.',
  'not-saved': 'This device is missing from your account.',
  'key-changed': 'This device was registered with an old key.',
} as const

const ARRIVAL = 'Notifications need an internet connection and can arrive late.'
const LIMITS = {
  ios: `${ARRIVAL} They do not sound through Silent mode or Focus like an alarm does. iPhone needs iOS 16.4 or later. After removing Nudgly from the Home Screen, turn them on again.`,
  android: `${ARRIVAL} They do not sound through Silent mode or Do Not Disturb like an alarm does.`,
  desktop: `${ARRIVAL} They do not sound through Focus or Do Not Disturb like an alarm does.`,
} as const

/** Where the device in use lets the user allow them again */
const UNBLOCK_STEPS = {
  ios: ['Open Settings → Notifications → Nudgly and turn on Allow Notifications.'],
  android: [
    'In the installed app, hold its icon and tap App info → Notifications.',
    'In Chrome, tap the icon beside the address, then Permissions → Notifications.',
    'Chrome itself must be allowed too, in Android Settings → Apps → Chrome → Notifications.',
  ],
  desktop: ['Allow them in the website settings of your browser.'],
} as const

function describeTest(result: TestResult | null): string {
  if (!result) return 'The test could not be sent. Check your connection and try again.'
  const { sent, total, failures } = result
  if (total === 0) return 'No device is registered. Turn notifications off and on again.'
  const devices = total === 1 ? '1 device' : `${total} devices`
  if (sent === total) return `Test sent to ${devices}.`
  const reasons = Object.entries(failures).map(([status, count]) => `${status} (${count})`)
  return `Test sent to ${sent} of ${devices}. Failed: ${reasons.join(', ')}.`
}

function Explanation({ children }: { children: ReactNode }) {
  return (
    <TextRow>
      <div className="text-[15px]">{children}</div>
    </TextRow>
  )
}

export function NotificationsSection({ push }: { push: PushDevice }) {
  const device = getDeviceKind()
  const [state, setState] = useState<PushState | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [message, setMessage] = useState('')
  /** Undefined until known, and null when they could not be loaded */
  const [devices, setDevices] = useState<RegisteredDevice[] | null>()

  const lastLoad = useRef(0)
  const loadDevices = useCallback(async () => {
    const current = ++lastLoad.current
    const next = await push.listDevices()
    if (current === lastLoad.current) setDevices(next)
  }, [push])

  // The permission can change in the iOS settings, so look again when the app comes back.
  useEffect(() => {
    let latest = 0
    const check = () => {
      if (document.visibilityState !== 'visible') return
      const current = ++latest
      void push.getState().then((next) => {
        if (current === latest) setState(next)
      })
      void loadDevices()
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      latest = -1
      document.removeEventListener('visibilitychange', check)
    }
  }, [push, loadDevices])

  /** Shows the outcome of an action that is already running. */
  async function finish(action: Promise<string>) {
    setIsBusy(true)
    setMessage('')
    const text = await action
    setState(await push.getState())
    void loadDevices()
    setMessage(text)
    setIsBusy(false)
  }

  const enable = () => {
    // Must stay the first call: iOS only asks for permission directly in a tap.
    const enabling = push.enable()
    void finish(enabling.then((result) => ENABLE_MESSAGES[result]))
  }

  return (
    <>
      <Group
        title="Notifications"
        footer={
          <>
            {/* Always mounted, because screen readers only announce changes of known regions. */}
            <p role="status" className="text-[15px] text-label not-empty:pb-2">
              {message}
            </p>
            <p>{LIMITS[device]}</p>
          </>
        }
      >
        {state === null && <TextRow>Checking…</TextRow>}

        {state?.kind === 'unsupported' && (
          <Explanation>
            This browser does not support notifications. On iPhone, update to iOS 16.4 or later.
          </Explanation>
        )}

        {state?.kind === 'needs-install' && (
          <Explanation>
            <p>Notifications only work in the installed app:</p>
            <ol className="list-decimal pl-5">
              <li>Tap Share in Safari.</li>
              <li>Tap Add to Home Screen.</li>
              <li>Open Nudgly from the Home Screen and return to Settings.</li>
            </ol>
          </Explanation>
        )}

        {state?.kind === 'blocked' && (
          <Explanation>
            <p>Notifications are blocked for Nudgly.</p>
            {UNBLOCK_STEPS[device].map((step) => (
              <p key={step}>{step}</p>
            ))}
          </Explanation>
        )}

        {state?.kind === 'off' && (
          <ButtonRow disabled={isBusy} onClick={enable}>
            Enable Notifications
          </ButtonRow>
        )}

        {state?.kind === 'broken' && (
          <>
            <Explanation>
              <p className="font-semibold">Notifications will not arrive</p>
              <p>{BROKEN_REASONS[state.reason]}</p>
            </Explanation>
            <ButtonRow disabled={isBusy} onClick={enable}>
              Turn On Again
            </ButtonRow>
          </>
        )}

        {state?.kind === 'on' && (
          <>
            <TextRow>
              This Device
              <span className="text-label-2">{state.isVerified ? 'On' : 'On, not checked'}</span>
            </TextRow>
            <ButtonRow
              disabled={isBusy}
              onClick={() => {
                void finish(push.sendTest().then(describeTest))
              }}
            >
              Send Test Notification
            </ButtonRow>
            <ButtonRow
              disabled={isBusy}
              onClick={() => {
                void finish(push.turnOff().then(() => 'Notifications are off on this device.'))
              }}
            >
              Turn Off on This Device
            </ButtonRow>
          </>
        )}
      </Group>
      {devices !== undefined && (
        <DeviceList
          devices={devices}
          onReload={loadDevices}
          onRemove={async (id) => {
            const isRemoved = await push.removeDevice(id)
            // It stays away, also when the new list cannot be loaded.
            if (isRemoved) setDevices((all) => all?.filter((device) => device.id !== id) ?? all)
            await loadDevices()
            return isRemoved
          }}
        />
      )}
    </>
  )
}
