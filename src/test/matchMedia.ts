import { vi } from 'vitest'

/** Replaces window.matchMedia, which jsdom lacks. Returns a function that changes a query live. */
export function stubMatchMedia(initial: Record<string, boolean>) {
  const matches = new Map(Object.entries(initial))
  const targets = new Map<string, EventTarget>()

  vi.stubGlobal('matchMedia', (query: string) => {
    const target = targets.get(query) ?? new EventTarget()
    targets.set(query, target)
    return {
      matches: matches.get(query) ?? false,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    }
  })

  return (query: string, value: boolean) => {
    matches.set(query, value)
    targets.get(query)?.dispatchEvent(new Event('change'))
  }
}
