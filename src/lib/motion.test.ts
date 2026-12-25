import { afterEach, beforeEach, expect, test, vi, type MockInstance } from 'vitest'
import { finishScene, startScene } from './motion'

const MOVE = [{ transform: 'translateX(10px)' }, { transform: 'none' }]

/** Stands in for those of the browser, which jsdom does not have */
const animations: Record<'play' | 'pause' | 'cancel', ReturnType<typeof vi.fn>>[] = []
const getPlayed = () =>
  animations.filter(({ pause, play }) => pause.mock.calls.length === play.mock.calls.length)
let animate: MockInstance<Element['animate']>

beforeEach(() => {
  vi.useFakeTimers()
  animations.length = 0
  animate = vi.spyOn(Element.prototype, 'animate').mockImplementation(() => {
    const animation = { play: vi.fn(), pause: vi.fn(), cancel: vi.fn() }
    animations.push(animation)
    return animation as unknown as Animation
  })
})
afterEach(() => {
  finishScene('test')
  document.body.replaceChildren()
  vi.useRealTimers()
})

function start() {
  const scene = startScene('test')
  const ghost = document.createElement('div')
  scene.addGhost(document.body, ghost)
  scene.animate(ghost, MOVE, { duration: 480 })
  scene.animate(document.body, MOVE, { duration: 480 })
  scene.setStyle(document.body, 'overflow', 'hidden')
  return { scene, ghost }
}

/** Until just before the start */
function showFirstFrame() {
  vi.advanceTimersToNextFrame()
  vi.advanceTimersToNextFrame()
}

function expectNothingLeft() {
  expect(document.querySelector('[data-ghost]')).toBeNull()
  expect(document.body.style.overflow).toBe('')
  for (const { cancel } of animations) expect(cancel).toHaveBeenCalledOnce()
}

test('a scene plays together after its first frame, and has its whole time from then on', () => {
  const { ghost } = start()
  showFirstFrame()
  expect(getPlayed()).toHaveLength(0)
  vi.advanceTimersByTime(1)
  expect(getPlayed()).toHaveLength(2)
  vi.advanceTimersByTime(599)
  expect(ghost.isConnected).toBe(true)
  vi.advanceTimersByTime(1)
  expectNothingLeft()
})

test('a scene ends when there are no frames, as in the background', () => {
  vi.stubGlobal('requestAnimationFrame', () => 0)
  const { ghost } = start()
  // The first frame can take long, and must not cost the whole scene.
  vi.advanceTimersByTime(1000)
  expect(ghost.isConnected).toBe(true)
  vi.advanceTimersByTime(600)
  expect(getPlayed()).toHaveLength(0)
  expectNothingLeft()
})

test.each(['before', 'after'])('a scene that is ended %s its first frame never plays', (when) => {
  const { scene } = start()
  if (when === 'after') showFirstFrame()
  scene.finish()
  expectNothingLeft()
  // Neither a timer nor an animation frame that would play it
  expect(vi.getTimerCount()).toBe(0)
  expect(getPlayed()).toHaveLength(0)
})

test('an animation that joins later plays at once, and the scene waits for it', () => {
  const { scene, ghost } = start()
  showFirstFrame()
  vi.advanceTimersByTime(1)
  scene.animate(ghost, MOVE, { duration: 980 })
  expect(animations.at(-1)?.pause).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1099)
  expect(ghost.isConnected).toBe(true)
  vi.advanceTimersByTime(1)
  expectNothingLeft()
})

test('a scene can start without waiting', () => {
  const { scene } = start()
  scene.play()
  expect(getPlayed()).toHaveLength(2)
  vi.advanceTimersByTime(599)
  for (const { play } of animations) expect(play).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(1)
  expectNothingLeft()
})

test('a movement stays at its end for a moment, because WebKit can cut that off', () => {
  const { scene } = start()
  scene.animate(document.body, MOVE, { duration: 400, easing: 'ease-out' })
  const [from, to] = MOVE
  expect(animate).toHaveBeenLastCalledWith(
    [{ ...from, easing: 'ease-out' }, { ...to, offset: 0.8 }, to],
    { fill: 'both', duration: 500, easing: 'linear' },
  )
})
