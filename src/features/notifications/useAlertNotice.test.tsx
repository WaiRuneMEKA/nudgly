import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { PushDeviceContext } from './pushContext'
import type { EnableResult, PushDevice, RegisteredDevice } from './pushDevice'
import type { PushState } from './pushState'
import { useAlertNotice } from './useAlertNotice'

function Form({ alertCount }: { alertCount: number }) {
  const { text, canEnable, isBusy, result, enable } = useAlertNotice(alertCount)
  return (
    <>
      <p>{text}</p>
      {canEnable && (
        <button
          disabled={isBusy}
          onClick={(event) => {
            enable(event.currentTarget, () => document.querySelector('input'))
          }}
        >
          Enable
        </button>
      )}
      <p role="status">{result?.text}</p>
      <input />
    </>
  )
}

function setup(state: PushState, devices: RegisteredDevice[] | null = []) {
  const current = { state, devices }
  let answer: (result: EnableResult) => void = () => undefined
  const enabling = new Promise<EnableResult>((resolve) => {
    answer = resolve
  })
  const push = {
    getState: vi.fn(() => Promise.resolve(current.state)),
    listDevices: vi.fn(() => Promise.resolve(current.devices)),
    enable: vi.fn(() => enabling),
    wasTurnedOff: () => false,
  }
  const show = (alertCount: number) => (
    <PushDeviceContext value={push as unknown as PushDevice}>
      <Form alertCount={alertCount} />
    </PushDeviceContext>
  )
  return { push, current, answer, show }
}
const comeBack = () =>
  act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
  })

test('nobody is asked without an alert, nor about devices while this one is on', async () => {
  const { push, show } = setup({ kind: 'on', isVerified: true })
  const { rerender } = render(show(0))
  await comeBack()
  expect(push.getState).not.toHaveBeenCalled()
  rerender(show(1))
  await vi.waitFor(() => {
    expect(push.getState).toHaveBeenCalledOnce()
  })
  expect(push.listDevices).not.toHaveBeenCalled()
})

test('asks once, while the click is still being handled', async () => {
  const { push, current, answer, show } = setup({ kind: 'off' })
  render(show(1))
  const button = await screen.findByRole('button')
  // No await between these lines: iOS ignores a permission request that comes later.
  fireEvent.click(button)
  expect(push.enable).toHaveBeenCalledOnce()
  fireEvent.click(button)
  expect(push.enable).toHaveBeenCalledOnce()
  expect(button).toHaveProperty('disabled', true)

  // The permission is there, but not the subscription.
  current.state = { kind: 'broken', reason: 'no-subscription' }
  await comeBack()
  expect(push.getState).toHaveBeenCalledOnce()

  current.state = { kind: 'on', isVerified: true }
  await act(async () => {
    answer('enabled')
    await Promise.resolve()
  })
  await vi.waitFor(() => {
    expect(screen.queryByRole('button')).toBeNull()
  })
  expect(screen.getByRole('status').textContent).toBe('Notifications are on.')
  expect(document.activeElement).toBe(screen.getByRole('textbox'))
})

test('a failure stays one while the server cannot say more', async () => {
  const { current, answer, show } = setup({ kind: 'off' })
  render(show(1))
  fireEvent.click(await screen.findByRole('button'))
  current.state = { kind: 'on', isVerified: false }
  await act(async () => {
    answer('failed')
    await Promise.resolve()
  })
  expect(await screen.findByText(/could not be turned on/)).toBeTruthy()
  expect(screen.getByText(/no other device will get this alert/)).toBeTruthy()
  expect(screen.getByRole('button')).toHaveProperty('disabled', false)
  expect(document.activeElement).toBe(screen.getByRole('button'))
})

test('an old outcome goes away when something else has changed', async () => {
  const { current, answer, show } = setup({ kind: 'off' })
  render(show(1))
  fireEvent.click(await screen.findByRole('button'))
  await act(async () => {
    answer('not-allowed')
    await Promise.resolve()
  })
  expect(await screen.findByText('Notifications were not allowed.')).toBeTruthy()
  current.state = { kind: 'on', isVerified: true }
  await comeBack()
  await vi.waitFor(() => {
    expect(screen.getByRole('status').textContent).toBe('')
  })
})
