import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { AppUpdater } from '../lib/appUpdater'
import { UpdateBar } from './UpdateBar'

function fakeUpdater() {
  let ready = false
  let notify: () => void = () => undefined
  const set = (value: boolean) => {
    ready = value
    notify()
  }
  const updater = {
    start: () => Promise.resolve(),
    subscribe: (listener: () => void) => {
      notify = listener
      return () => undefined
    },
    isUpdateReady: () => ready,
    isUpdatePending: () => false,
    applyUpdate: vi.fn(),
    dismiss: vi.fn(() => {
      set(false)
    }),
  } satisfies AppUpdater
  return { updater, set }
}

test('appears only when an update is ready', () => {
  const { updater, set } = fakeUpdater()
  render(<UpdateBar updater={updater} />)
  // The live region is there from the start and is only filled later.
  const status = screen.getByRole('status')
  expect(status.textContent).toBe('')
  expect(screen.queryByRole('button')).toBeNull()
  act(() => {
    set(true)
  })
  expect(screen.getByRole('status')).toBe(status)
  expect(status.textContent).toBe('Update Available')
})

test('Later closes the bar and does not apply the update', async () => {
  const { updater, set } = fakeUpdater()
  set(true)
  render(<UpdateBar updater={updater} />)
  await userEvent.click(screen.getByRole('button', { name: 'Later' }))
  expect(screen.queryByText('Update Available')).toBeNull()
  expect(updater.applyUpdate).not.toHaveBeenCalled()
})

test('Update applies the update', async () => {
  const { updater, set } = fakeUpdater()
  set(true)
  render(<UpdateBar updater={updater} />)
  await userEvent.click(screen.getByRole('button', { name: 'Update' }))
  expect(updater.applyUpdate).toHaveBeenCalledOnce()
})
