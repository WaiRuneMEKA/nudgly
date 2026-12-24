import type { CSSProperties } from 'react'
import { getItemPalettes, type ItemPalette } from '../../../shared/itemColors'

type Style = CSSProperties & Record<`--item-${keyof ItemPalette}`, string>

const cache = new Map<string, Style>()

/** The colors of an item as --item-text, --item-fill, --item-bar and --item-dot, for both modes. */
export function getItemStyle(color: string): Style {
  const known = cache.get(color)
  if (known) return known
  const { light, dark } = getItemPalettes(color)
  const get = (name: keyof ItemPalette) => `light-dark(${light[name]}, ${dark[name]})`
  const style: Style = {
    '--item-text': get('text'),
    '--item-fill': get('fill'),
    '--item-bar': get('bar'),
    '--item-dot': get('dot'),
    '--item-strong': get('strong'),
    '--item-onStrong': get('onStrong'),
  }
  cache.set(color, style)
  return style
}
