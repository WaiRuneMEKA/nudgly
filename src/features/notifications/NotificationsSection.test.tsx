import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { stubMatchMedia } from '../../test/matchMedia'
import { NotificationsSection } from './NotificationsSection'
import type { EnableResult, RegisteredDevice, TestResult } from './pushDevice'
import type { PushState } from './pushState'

function fakePush(initial: PushState) {
  const state = { current: initial }
  const push = {
    getState: vi.fn(() => Promise.resolve(state.current)),
    enable: vi.fn(() => {
      state.current = { kind: 'on', isVerified: true }
      return Promise.resolve<EnableResult>('enabled')
    }),
    turnOff: vi.fn(() => {
      state.current = { kind: 'off' }
      return Promise.resolve()
    }),
    wasTurnedOff: vi.fn(() => false),
    sendTest: vi.fn(() => Promise.resolve<TestResult | null>(null)),
    listDevices: vi.fn(() => Promise.resolve<RegisteredDevice[] | null>([])),
    removeDevice: vi.fn(() => Promise.resolve(true)),
    hidesTaps: vi.fn(() => Promise.resolve(false)),
    getShownTags: vi.fn(() => Promise.resolve<string[]>([])),
  }
  return { push, state }
}

const status = () => screen.getByRole('status').textContent
const buttons = () => screen.queryAllByRole('button').map((button) => button.textContent)

test.each<[PushState, RegExp, string[]]>([
  [{ kind: 'unsupported' }, /does not support notifications/, []],
  [{ kind: 'needs-install' }, /Add to Home Screen/, []],
  [{ kind: 'blocked' }, /blocked for Nudgly/, []],
  [{ kind: 'off' }, /Enable Notifications/, ['Enable Notifications']],
  [{ kind: 'broken', reason: 'no-subscription' }, /no longer registered/, ['Turn On Again']],
  [{ kind: 'broken', reason: 'not-saved' }, /missing from your account/, ['Turn On Again']],
  [{ kind: 'broken', reason: 'key-changed' }, /old key/, ['Turn On Again']],
  [
    { kind: 'on', isVerified: true },
    /This Device/,
    ['Send Test Notification', 'Turn Off on This Device'],
  ],
  [
    { kind: 'on', isVerified: false },
    /not checked/,
    ['Send Test Notification', 'Turn Off on This Device'],
  ],
])('shows %j', async (state, text, expectedButtons) => {
  const { push } = fakePush(state)
  render(<NotificationsSection push={push} />)
  // The limits below also mention some of these words, so only the rows are searched.
  await vi.waitFor(() => {
    expect(document.querySelector('section > div')?.textContent).toMatch(text)
  })
  expect(buttons()).toEqual(expectedButtons)
  expect(push.enable).not.toHaveBeenCalled()
})

test('enable, test and turn off, each with a visible result', async () => {
  const user = userEvent.setup()
  const { push } = fakePush({ kind: 'off' })
  render(<NotificationsSection push={push} />)

  await user.click(await screen.findByRole('button', { name: 'Enable Notifications' }))
  expect(status()).toBe('Notifications are on.')

  const test = () => user.click(screen.getByRole('button', { name: 'Send Test Notification' }))
  push.sendTest.mockResolvedValueOnce({ sent: 1, total: 1, failures: {} })
  await test()
  expect(status()).toBe('Test sent to 1 device.')
  push.sendTest.mockResolvedValueOnce({ sent: 1, total: 3, failures: { 403: 1, 410: 1 } })
  await test()
  expect(status()).toBe('Test sent to 1 of 3 devices. Failed: 403 (1), 410 (1).')
  await test()
  expect(status()).toMatch(/could not be sent/)

  await user.click(screen.getByRole('button', { name: 'Turn Off on This Device' }))
  expect(status()).toBe('Notifications are off on this device.')
  expect(buttons()).toEqual(['Enable Notifications'])
})

test.each<[string, PushState]>([
  ['Enable Notifications', { kind: 'off' }],
  ['Turn On Again', { kind: 'broken', reason: 'no-subscription' }],
])('%s asks while the tap is still being handled', async (name, state) => {
  const { push } = fakePush(state)
  render(<NotificationsSection push={push} />)
  const button = await screen.findByRole('button', { name })

  // No await between these two lines: iOS ignores a permission request that comes later.
  fireEvent.click(button)
  expect(push.enable).toHaveBeenCalledOnce()

  expect(await screen.findByText('Notifications are on.')).toBeTruthy()
})

test('explains when permission was not given', async () => {
  const { push, state } = fakePush({ kind: 'off' })
  push.enable.mockImplementationOnce(() => {
    state.current = { kind: 'blocked' }
    return Promise.resolve('not-allowed')
  })
  render(<NotificationsSection push={push} />)
  await userEvent.click(await screen.findByRole('button', { name: 'Enable Notifications' }))
  expect(status()).toBe('Notifications were not allowed.')
  expect(screen.getByText(/are blocked/)).toBeTruthy()
})

test.each<[string, string, RegExp, RegExp]>([
  ['an iPhone', 'iPhone', /Allow Notifications/, /Chrome|browser/],
  ['Android', 'Linux; Android 10; K', /App info.*beside the address.*Chrome itself/, /iPhone|Home Screen/],
  ['a computer', 'X11; Linux x86_64', /website settings of your browser/, /iPhone|Android|Home Screen/],
])('says how to allow them on %s', async (_name, userAgent, own, others) => {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 0 })
  const { push } = fakePush({ kind: 'blocked' })
  render(<NotificationsSection push={push} />)
  await screen.findByText(/are blocked/)
  const section = document.querySelector('section')?.textContent
  expect(section).toMatch(own)
  expect(section).not.toMatch(others)
})

test('looks again when the app returns to the foreground', async () => {
  const { push, state } = fakePush({ kind: 'blocked' })
  render(<NotificationsSection push={push} />)
  await screen.findByText(/are blocked/)
  state.current = { kind: 'off' }
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(await screen.findByRole('button', { name: 'Enable Notifications' })).toBeTruthy()
})

describe('the devices', () => {
  const PHONE: RegisteredDevice = {
    id: 'phone',
    name: 'iPhone',
    createdAt: '2026-12-24T05:00:00Z',
    lastSuccessAt: null,
    isThisDevice: true,
  }
  const MAC: RegisteredDevice = { ...PHONE, id: 'mac', name: 'Mac', isThisDevice: false }

  beforeEach(() => {
    stubMatchMedia({})
    // The test browser has no modal dialogs.
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true
    }
  })

  const removeMac = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Mac' }))
    const question = screen.getByRole('dialog')
    await userEvent.click(within(question).getByRole('button', { name: 'Remove Device' }))
  }

  test('show also while notifications are off here, and only others can be removed', async () => {
    const { push } = fakePush({ kind: 'off' })
    push.listDevices.mockResolvedValue([PHONE, MAC])
    render(<NotificationsSection push={push} />)
    expect(await screen.findByText('This Device')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Enable Notifications' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Remove iPhone' })).toBeNull()

    push.listDevices.mockResolvedValue([PHONE])
    await removeMac()
    expect(push.removeDevice).toHaveBeenCalledExactlyOnceWith('mac')
    expect(screen.queryByText('Mac')).toBeNull()
  })

  test('nothing is removed after Cancel, and a failure keeps the device', async () => {
    const { push } = fakePush({ kind: 'off' })
    push.listDevices.mockResolvedValue([MAC])
    render(<NotificationsSection push={push} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Mac' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(push.removeDevice).not.toHaveBeenCalled()

    push.removeDevice.mockResolvedValueOnce(false)
    await removeMac()
    expect(await screen.findByText(/could not be removed/)).toBeTruthy()
    expect(screen.getByText('Mac')).toBeTruthy()
  })

  test('a list that cannot be loaded does not show an old one', async () => {
    const { push } = fakePush({ kind: 'off' })
    push.listDevices.mockResolvedValueOnce([MAC]).mockResolvedValueOnce(null)
    render(<NotificationsSection push={push} />)
    await screen.findByText('Mac')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(await screen.findByText(/could not be loaded/)).toBeTruthy()
    expect(screen.queryByText('Mac')).toBeNull()
    push.listDevices.mockResolvedValue([MAC])
    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }))
    expect(await screen.findByText('Mac')).toBeTruthy()
  })
})
