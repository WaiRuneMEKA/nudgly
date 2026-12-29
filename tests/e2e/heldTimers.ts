import type { Page } from '@playwright/test'

declare global {
  interface Window {
    getHeldTimers: () => number[]
    fireHeldTimers: (ids?: number[]) => number
  }
}

/**
 * Timers of one length wait until `window.fireHeldTimers()` is called, which returns how many there
 * were. It can also fire only some of them. So a test decides what comes first, and not the speed of the machine.
 */
export const holdTimers = (page: Page, held: number) =>
  page.addInitScript((held) => {
    const timers = new Map<number, () => void>()
    const setTimeout = window.setTimeout.bind(window)
    const clearTimeout = window.clearTimeout.bind(window)
    let lastId = 1e6
    const hold = (run: (...values: unknown[]) => void, ms?: number, ...values: unknown[]) => {
      if (ms !== held) return setTimeout(run, ms, ...values)
      timers.set(++lastId, () => {
        run(...values)
      })
      return lastId
    }
    Object.assign(window, {
      setTimeout: hold,
      clearTimeout(id?: number) {
        if (id === undefined || !timers.delete(id)) clearTimeout(id)
      },
      getHeldTimers: () => [...timers.keys()],
      fireHeldTimers(ids = [...timers.keys()]) {
        const runs = ids.flatMap((id) => timers.get(id) ?? [])
        for (const id of ids) timers.delete(id)
        for (const run of runs) run()
        return runs.length
      },
    })
  }, held)
