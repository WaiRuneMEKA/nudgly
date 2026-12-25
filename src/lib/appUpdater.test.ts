import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createAppUpdater } from './appUpdater'

const HOUR = 60 * 60 * 1000

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function returnToForeground() {
  document.dispatchEvent(new Event('visibilitychange'))
}

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = 'installing'
  postMessage = vi.fn()

  setState(state: ServiceWorkerState) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}

class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null
  waiting: FakeWorker | null = null
  active: FakeWorker | null = null
  update = vi.fn(() => Promise.resolve())

  /** Runs a new worker through install, up to the point where it waits. */
  install() {
    const worker = new FakeWorker()
    this.installing = worker
    this.dispatchEvent(new Event('updatefound'))
    this.installing = null
    this.waiting = worker
    worker.setState('installed')
    return worker
  }
}

async function setup(prepare?: (registration: FakeRegistration) => void, failures = 0) {
  const registration = new FakeRegistration()
  registration.active = new FakeWorker()
  prepare?.(registration)
  const container = Object.assign(new EventTarget(), {
    register: vi.fn(() => Promise.resolve(registration)),
  })
  const reload = vi.fn()
  const updater = createAppUpdater({
    container: container as unknown as ServiceWorkerContainer,
    scriptUrl: '/sw.js',
    reload,
  })
  if (failures) vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  for (let i = 0; i < failures; i++) {
    container.register.mockRejectedValueOnce(new TypeError('network'))
  }
  await updater.start()
  return { updater, registration, container, reload }
}

test('the first install is not announced as an update', async () => {
  const { updater, registration } = await setup((r) => {
    r.active = null
  })
  registration.install()
  expect(updater.isUpdateReady()).toBe(false)
})

test('announces a new version and notifies subscribers', async () => {
  const { updater, registration, reload } = await setup()
  const listener = vi.fn()
  updater.subscribe(listener)
  const worker = registration.install()
  expect(updater.isUpdateReady()).toBe(true)
  expect(listener).toHaveBeenCalledOnce()
  expect(worker.postMessage).not.toHaveBeenCalled()
  expect(reload).not.toHaveBeenCalled()
})

test('announces a version that was already waiting at launch', async () => {
  const { updater } = await setup((r) => {
    r.waiting = new FakeWorker()
  })
  expect(updater.isUpdateReady()).toBe(true)
})

test('Later hides the prompt without activating or reloading, until the next version', async () => {
  const { updater, registration, reload } = await setup()
  expect(updater.isUpdatePending()).toBe(false)
  const worker = registration.install()
  updater.dismiss()
  expect(updater.isUpdateReady()).toBe(false)
  expect(updater.isUpdatePending()).toBe(true)
  expect(worker.postMessage).not.toHaveBeenCalled()
  expect(reload).not.toHaveBeenCalled()

  registration.install()
  expect(updater.isUpdateReady()).toBe(true)
})

test('Update activates the waiting version and reloads once it is active', async () => {
  const { updater, registration, container, reload } = await setup()
  const worker = registration.install()
  updater.applyUpdate()
  updater.applyUpdate()
  expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'SKIP_WAITING' })
  expect(reload).not.toHaveBeenCalled()

  worker.setState('activating')
  container.dispatchEvent(new Event('controllerchange'))
  expect(reload).not.toHaveBeenCalled()
  worker.setState('activated')
  expect(reload).toHaveBeenCalledOnce()
})

test('Update works again when the user has kept the page', async () => {
  const { updater, registration, container, reload } = await setup()
  const accept = (worker: FakeWorker) => {
    updater.applyUpdate()
    registration.waiting = null
    worker.setState('activating')
    container.dispatchEvent(new Event('controllerchange'))
    worker.setState('activated')
  }
  const worker = registration.install()
  accept(worker)
  expect(reload).toHaveBeenCalledTimes(1)
  updater.applyUpdate()
  expect(reload).toHaveBeenCalledTimes(2)

  // Another tab accepts a newer version. Nobody has pressed Update for that here.
  updater.dismiss()
  worker.setState('redundant')
  container.dispatchEvent(new Event('controllerchange'))
  expect(reload).toHaveBeenCalledTimes(2)
  expect(updater.isUpdateReady()).toBe(true)

  accept(registration.install())
  expect(reload).toHaveBeenCalledTimes(3)
})

test('an update accepted in another tab only shows the prompt here', async () => {
  const { updater, container, reload } = await setup()
  container.dispatchEvent(new Event('controllerchange'))
  expect(updater.isUpdateReady()).toBe(true)
  expect(reload).not.toHaveBeenCalled()

  updater.applyUpdate()
  expect(reload).toHaveBeenCalledOnce()
})

test('checks for updates on return to the foreground and tolerates being offline', async () => {
  const { registration } = await setup()
  registration.update.mockRejectedValueOnce(new TypeError('offline'))
  returnToForeground()
  returnToForeground()
  expect(registration.update).toHaveBeenCalledTimes(2)
})

test('checks for updates every hour, but only while visible', async () => {
  const { registration } = await setup()
  await vi.advanceTimersByTimeAsync(2 * HOUR)
  expect(registration.update).toHaveBeenCalledTimes(2)

  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await vi.advanceTimersByTimeAsync(2 * HOUR)
  expect(registration.update).toHaveBeenCalledTimes(2)
})

test.each([
  ['return to the foreground', returnToForeground],
  ['being back online', () => window.dispatchEvent(new Event('online'))],
])('a failed registration is retried on %s', async (_name, trigger) => {
  const { updater, registration, container } = await setup(undefined, 2)
  expect(container.register).toHaveBeenCalledTimes(1)

  trigger()
  await vi.advanceTimersByTimeAsync(0)
  expect(container.register).toHaveBeenCalledTimes(2)

  // Several triggers at once start a single attempt.
  trigger()
  trigger()
  await vi.advanceTimersByTimeAsync(0)
  expect(container.register).toHaveBeenCalledTimes(3)

  // Registered now: no further attempts, and updates are noticed.
  trigger()
  await vi.advanceTimersByTimeAsync(0)
  expect(container.register).toHaveBeenCalledTimes(3)
  registration.install()
  expect(updater.isUpdateReady()).toBe(true)
})

test('retries do not add duplicate listeners', async () => {
  const { updater, registration } = await setup(undefined, 1)
  await updater.start()
  returnToForeground()
  await vi.advanceTimersByTimeAsync(0)
  registration.update.mockClear()
  returnToForeground()
  expect(registration.update).toHaveBeenCalledOnce()
})

test('after Later the prompt returns in the foreground once 4 hours have passed', async () => {
  const { updater, registration, reload } = await setup()
  registration.install()
  updater.dismiss()

  await vi.advanceTimersByTimeAsync(4 * HOUR - 1)
  returnToForeground()
  expect(updater.isUpdateReady()).toBe(false)

  await vi.advanceTimersByTimeAsync(1)
  expect(updater.isUpdateReady()).toBe(false)
  returnToForeground()
  expect(updater.isUpdateReady()).toBe(true)

  // Later again starts a new quiet period.
  updater.dismiss()
  returnToForeground()
  expect(updater.isUpdateReady()).toBe(false)
  expect(reload).not.toHaveBeenCalled()
})

test('the prompt also returns when another tab already activated the update', async () => {
  const { updater, container } = await setup()
  container.dispatchEvent(new Event('controllerchange'))
  updater.dismiss()
  await vi.advanceTimersByTimeAsync(4 * HOUR)
  returnToForeground()
  expect(updater.isUpdateReady()).toBe(true)
})

test('nothing is shown in the foreground when no update is pending', async () => {
  const { updater } = await setup()
  await vi.advanceTimersByTimeAsync(5 * HOUR)
  returnToForeground()
  expect(updater.isUpdateReady()).toBe(false)
})
