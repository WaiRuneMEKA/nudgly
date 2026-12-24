/** Colors of an item in one mode, all as "#rrggbb". */
export interface ItemPalette {
  /** Text on the fill, and the bar and the icon beside it. */
  text: string
  fill: string
  bar: string
  dot: string
  /** The open item in its details: a full color, and the text on it. */
  strong: string
  onStrong: string
}

type Rgb = readonly [number, number, number]

const WHITE: Rgb = [255, 255, 255]
const BLACK: Rgb = [0, 0, 0]
const MIN_TEXT_CONTRAST = 4.5
/** Enough to see a white or pale yellow bar on a white page. */
const MIN_BAR_CONTRAST = 1.5

function parse(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

const toHex = (color: Rgb) =>
  `#${color.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`

/** The amount of the second color is from 0 to 1. */
const mix = (a: Rgb, b: Rgb, amount: number): Rgb => [
  a[0] + (b[0] - a[0]) * amount,
  a[1] + (b[1] - a[1]) * amount,
  a[2] + (b[2] - a[2]) * amount,
]

function getLuminance(color: Rgb): number {
  const [red, green, blue] = color.map((part) => {
    const value = part / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function getRatio(a: Rgb, b: Rgb): number {
  const [low = 0, high = 0] = [getLuminance(a), getLuminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

/** The contrast of two colors as in WCAG, from 1 to 21. */
export function getContrast(a: string, b: string): number {
  return getRatio(parse(a), parse(b))
}

/** Moves the color toward another one in small steps until it is good. */
function shift(color: Rgb, toward: Rgb, isGood: (color: Rgb) => boolean): Rgb {
  for (let amount = 0; amount < 1; amount += 0.05) {
    const next = mix(color, toward, amount)
    if (isGood(next)) return next
  }
  return toward
}

/** White text as long as the color stays recognizable, and otherwise black. */
function getStrong(color: Rgb): Pick<ItemPalette, 'strong' | 'onStrong'> {
  if (getRatio(color, WHITE) < 3) return { strong: toHex(color), onStrong: toHex(BLACK) }
  const strong = shift(color, BLACK, (next) => getRatio(next, WHITE) >= MIN_TEXT_CONTRAST)
  return { strong: toHex(strong), onStrong: toHex(WHITE) }
}

function getLight(color: Rgb): ItemPalette {
  const bar = shift(color, BLACK, (next) => getRatio(next, WHITE) >= MIN_BAR_CONTRAST)
  const fill = mix(bar, WHITE, 0.73)
  const text = shift(
    mix(bar, BLACK, 0.42),
    BLACK,
    (next) => getRatio(next, fill) >= MIN_TEXT_CONTRAST,
  )
  return {
    text: toHex(text),
    fill: toHex(fill),
    bar: toHex(bar),
    dot: toHex(bar),
    ...getStrong(bar),
  }
}

function getDark(color: Rgb): ItemPalette {
  const getFill = (text: Rgb) => mix(text, BLACK, 0.71)
  const text = shift(color, WHITE, (next) => getRatio(next, getFill(next)) >= MIN_TEXT_CONTRAST)
  return {
    text: toHex(text),
    fill: toHex(getFill(text)),
    bar: toHex(text),
    dot: toHex(mix(text, BLACK, 0.26)),
    ...getStrong(color),
  }
}

/** Readable colors for any category color, also a dark navy in dark mode and white in light mode. */
export function getItemPalettes(color: string): {
  light: ItemPalette
  dark: ItemPalette
} {
  const rgb = parse(color)
  return { light: getLight(rgb), dark: getDark(rgb) }
}
