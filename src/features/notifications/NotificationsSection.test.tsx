import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { NotificationsSection } from './NotificationsSection'
import type { EnableResult, TestResult } from './pushDevice'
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
    sendTest: vi.fn(() => Promise.resolve<TestResult | null>(null)),
  }
  return { push, state }
}

const status = () => screen.getByRole('status').textContent
const buttons = () => screen.queryAllByRole('button').map((button) => button.textContent)

test.each<[PushState, RegExp, string[]]>([
  [{ kind: 'unsupported' }, /does not support notifications/, []],
  [{ kind: 'needs-install' }, /Add to Home Screen/, []],
  [{ kind: 'blocked' }, /Allow Notifications/, []],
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
