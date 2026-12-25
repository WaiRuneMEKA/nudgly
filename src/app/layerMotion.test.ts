import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { finishScenes } from '../lib/motion'
import { stubMatchMedia } from '../test/matchMedia'
import { playLayers, pullSheet, rememberLayer } from './layerMotion'

const play = vi.fn()
/** How far down the finger has pulled the sheet */
let offset = 0

beforeEach(() => {
  play.mockClear()
  offset = 0
  vi.stubGlobal(
    'DOMMatrix',
    class {
      m42 = offset
    },
  )
  vi.spyOn(Element.prototype, 'animate').mockImplementation(
    () => ({ play, pause: vi.fn(), cancel: vi.fn() }) as unknown as Animation,
  )
})
afterEach(() => {
  finishScenes()
  document.body.replaceChildren()
})

function open(motion: string) {
  const container = document.createElement('div')
  container.innerHTML = `<div data-layer="push"></div><div data-layer="${motion}"></div>`
  document.body.append(container)
  const layer = container.lastElementChild as HTMLElement
  return { container, layer }
}

test.each([
  ['sheet', false],
  ['sheet', true],
  ['push', false],
  ['search', false],
])('a layer closes at once: %s, reduced motion: %s', (motion, isReduced) => {
  stubMatchMedia({ '(prefers-reduced-motion: reduce)': isReduced })
  const { container, layer } = open(motion)
  offset = motion === 'sheet' ? 200 : 0
  rememberLayer(layer)
  layer.remove()
  playLayers(container, 'closed')
  expect(play).toHaveBeenCalled()
  expect(layer.isConnected).toBe(true)
  expect(layer.style.transform).toBe(isReduced ? 'translateY(200px)' : '')
})

test('a layer that opens waits for its first frame', () => {
  stubMatchMedia({})
  const { container } = open('sheet')
  playLayers(container, 'opened')
  expect(play).not.toHaveBeenCalled()
})

test('a sheet that is let go of moves at once', () => {
  stubMatchMedia({})
  const { layer } = open('sheet')
  const pull = pullSheet(layer)
  pull.move(50)
  pull.cancel()
  expect(play).toHaveBeenCalled()
})
