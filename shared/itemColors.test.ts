import { expect, test } from 'vitest'
import { getContrast, getItemPalettes } from './itemColors.ts'

const COLORS = [
  // The first categories of a new user
  '#007AFF',
  '#AF52DE',
  '#34C759',
  '#FF3B30',
  '#FF9500',
  // Difficult ones
  '#FFFFFF',
  '#000000',
  '#000080',
  '#FFFF00',
  '#FFCC00',
  '#808080',
  '#0000FF',
  '#003300',
]

test('getContrast follows WCAG', () => {
  expect(getContrast('#000000', '#FFFFFF')).toBeCloseTo(21)
  expect(getContrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2)
  expect(getContrast('#FF9500', '#FF9500')).toBe(1)
})

test.each(COLORS)('%s is readable in both modes', (color) => {
  const { light, dark } = getItemPalettes(color)
  for (const [palette, page] of [
    [light, '#FFFFFF'],
    [dark, '#000000'],
  ] as const) {
    expect(getContrast(palette.text, palette.fill)).toBeGreaterThanOrEqual(4.5)
    expect(getContrast(palette.bar, page)).toBeGreaterThanOrEqual(1.5)
    expect(getContrast(palette.dot, page)).toBeGreaterThanOrEqual(1.5)
  }
})

test('a color that is readable already stays as it is', () => {
  expect(getItemPalettes('#FF9500').light.bar).toBe('#ff9500')
  expect(getItemPalettes('#FF9500').dark).toMatchObject({
    bar: '#ff9500',
    text: '#ff9500',
  })
})

test.each(['#000080', '#FFFFFF', '#FFCC00', '#FF3B30', '#34C759', '#8E8E93'])(
  'text on the full color of %s is readable',
  (color) => {
    const { light, dark } = getItemPalettes(color)
    for (const { strong, onStrong } of [light, dark]) {
      expect(getContrast(strong, onStrong)).toBeGreaterThanOrEqual(4.5)
    }
  },
)
