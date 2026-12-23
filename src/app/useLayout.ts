import { useMediaQuery } from '../lib/useMediaQuery'

export type Layout = 'phone' | 'mac'

/**
 * The only place that decides between the two layouts. From 768px wide it is the Mac layout,
 * except on an iPhone in landscape: a touch screen at most 500px high.
 */
export const MAC_LAYOUT_QUERY =
  '(min-width: 768px) and (not ((pointer: coarse) and (max-height: 500px)))'

export function useLayout(): Layout {
  return useMediaQuery(MAC_LAYOUT_QUERY) ? 'mac' : 'phone'
}
