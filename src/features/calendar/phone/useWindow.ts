import { useState } from 'react'

export interface Window {
  first: number
  last: number
}

/**
 * The part of a very long row of pages that the scroller holds. Browsers cannot scroll millions of
 * pixels exactly, so this moves along when the target gets close to its end.
 */
export function useWindow(target: number, radius: number, limits: Window): Window {
  const [center, setCenter] = useState(target)
  if (Math.abs(target - center) > radius * 0.9) setCenter(target)
  return {
    first: Math.max(limits.first, center - radius),
    last: Math.min(limits.last, center + radius),
  }
}
