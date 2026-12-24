import { expect, test, vi } from 'vitest'
import type { PushDevice } from '../notifications/pushDevice'
import type { Session } from './session'
import { signOut } from './signOut'

test('removes the device before the session ends', async () => {
  const steps: string[] = []
  const push = {
    turnOff: vi.fn(async () => {
      steps.push('device: start')
      await Promise.resolve()
      steps.push('device: done')
    }),
  }
  const session = {
    end: vi.fn(() => {
      steps.push('session')
      return Promise.resolve()
    }),
  }
  await signOut(push as unknown as PushDevice, session as unknown as Session)
  expect(steps).toEqual(['device: start', 'device: done', 'session'])
})
