import { expect, test, vi } from 'vitest'
import { createNotificationClicks } from './notificationClicks'

function setup() {
  const container = new EventTarget()
  const clicks = createNotificationClicks(container as ServiceWorkerContainer)
  const send = (data: unknown) => container.dispatchEvent(new MessageEvent('message', { data }))
  return { clicks, send }
}

test('passes on the path of a tapped notification', () => {
  const { clicks, send } = setup()
  const listener = vi.fn()
  const unsubscribe = clicks.subscribe(listener)
  send({ type: 'OPEN_PATH', path: '/tasks' })
  expect(listener).toHaveBeenCalledExactlyOnceWith('/tasks')
  expect(clicks.count()).toBe(1)

  unsubscribe()
  send({ type: 'OPEN_PATH', path: '/' })
  expect(listener).toHaveBeenCalledOnce()
})

test('keeps a path that arrives before anyone listens, and delivers it once', () => {
  const { clicks, send } = setup()
  send({ type: 'OPEN_PATH', path: '/tasks' })
  const listener = vi.fn()
  clicks.subscribe(listener)()
  clicks.subscribe(listener)
  expect(listener).toHaveBeenCalledExactlyOnceWith('/tasks')
})

test('ignores other messages and other sites', () => {
  const { clicks, send } = setup()
  const listener = vi.fn()
  clicks.subscribe(listener)
  for (const data of [
    null,
    'OPEN_PATH',
    { type: 'OTHER', path: '/tasks' },
    { type: 'OPEN_PATH' },
    { type: 'OPEN_PATH', path: 'https://example.com' },
    { type: 'OPEN_PATH', path: '//example.com' },
  ]) {
    send(data)
  }
  expect(listener).not.toHaveBeenCalled()
  expect(clicks.count()).toBe(0)
})
