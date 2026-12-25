import { SPRING_EASING, SPRING_MS } from '../../shared/motionCurves'

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Instead of movement, for people who asked for less of it. */
export const FADE: KeyframeAnimationOptions = { duration: 200, easing: 'ease-out' }
const SPRING: KeyframeAnimationOptions = { duration: SPRING_MS, easing: SPRING_EASING }

/**
 * One transition: animations of what is on the screen, and of parts of the page before, which are
 * shown again on top without a function. The page itself is in its final state from the start, so
 * ending a scene at any time only removes decoration.
 *
 * All of it waits at its start until that has been painted. WebKit counts the time from before the
 * first frame, which is a slow one, so the fastest part of a spring would be over when it shows.
 */
export interface Scene {
  animate: (element: Element, keyframes: Keyframe[], options?: KeyframeAnimationOptions) => void
  /** Shows an element that React has removed, or a copy, until the scene ends. */
  addGhost: (host: Element, element: HTMLElement, box?: DOMRect) => void
  /** Styles for the time of the scene */
  setStyle: (element: HTMLElement, name: string, value: string) => void
  /** Starts at once: for what a finger has let go of, or something small that shows quickly. */
  play: () => void
  finish: () => void
}

/**
 * How long an animation stays at its end. WebKit starts to show it later than it counts, and leaves
 * out what is missing when its time is over, which is a jump at the end of a long way.
 */
const TAIL_MS = 100

/** Two keyframes, and then a third one that is like the second. */
function addTail([from, to]: Keyframe[], { easing, duration }: KeyframeAnimationOptions) {
  const total = Number(duration) + TAIL_MS
  return {
    keyframes: [{ ...from, easing }, { ...to, offset: Number(duration) / total }, { ...to }],
    timing: { duration: total, easing: 'linear' },
  }
}

/** How much longer a scene may wait for its first frame, which can be slow */
const START_LIMIT_MS = 1000

const scenes = new Set<Scene>()
const namedScenes = new Map<string, Scene>()

/** Ends the scene with that name, so that places can be measured again. */
export function finishScene(name: string) {
  namedScenes.get(name)?.finish()
}

/**
 * A scene with a name ends the one before with that name. The places of the hosts of ghosts can be
 * given when they were measured before, because measuring after a change lays out the page again.
 */
export function startScene(name?: string, origins = new Map<Element, DOMRect>()): Scene {
  if (name !== undefined) finishScene(name)
  const animations: Animation[] = []
  const undo: (() => void)[] = []
  let end = 0
  let timer: number | undefined
  let startTimer: number | undefined
  let isPlaying = false
  const keepFor = (ms: number) => {
    if (ms <= end) return
    end = ms
    window.clearTimeout(timer)
    // A timer, because an animation that never runs has no event for its end. It also ends a scene that
    // still waits, because there are no frames while the app is in the background.
    timer = window.setTimeout(scene.finish, isPlaying ? ms : ms + START_LIMIT_MS)
  }
  // The second of these comes after the first frame. The timer lets that frame end too: with less
  // waiting than this, or in the animation frame itself, WebKit still loses the start.
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      startTimer = window.setTimeout(scene.play, 0)
    })
  })
  const cancelStart = () => {
    cancelAnimationFrame(frame)
    window.clearTimeout(startTimer)
  }
  const scene: Scene = {
    animate(element, keyframes, options = {}) {
      const timing = { ...SPRING, ...options }
      // Fades with more keyframes are over before the end.
      const tail = keyframes.length === 2 ? addTail(keyframes, timing) : null
      // It stays at its end until the ghosts are gone.
      const animation = element.animate(tail?.keyframes ?? keyframes, {
        fill: 'both',
        ...timing,
        ...tail?.timing,
      })
      if (!isPlaying) animation.pause()
      animations.push(animation)
      keepFor(Number(timing.duration) + (timing.delay ?? 0) + TAIL_MS + 20)
    },
    addGhost(host, element, box) {
      if (box) {
        // At most once, see above.
        const origin = origins.get(host) ?? host.getBoundingClientRect()
        origins.set(host, origin)
        Object.assign(element.style, {
          position: 'absolute',
          margin: '0',
          inset: 'auto',
          left: `${box.left - origin.left}px`,
          top: `${box.top - origin.top}px`,
          width: `${box.width}px`,
          height: `${box.height}px`,
          maxWidth: 'none',
        })
      }
      element.inert = true
      element.ariaHidden = 'true'
      element.dataset.ghost = ''
      host.append(element)
      undo.push(() => {
        element.remove()
      })
      keepFor(20)
    },
    setStyle(element, name, value) {
      const before = element.style.getPropertyValue(name)
      element.style.setProperty(name, value)
      undo.push(() => {
        element.style.setProperty(name, before)
      })
      keepFor(20)
    },
    play() {
      if (isPlaying) return
      isPlaying = true
      cancelStart()
      for (const animation of animations) animation.play()
      // The time that it waited does not count.
      window.clearTimeout(timer)
      if (end > 0) timer = window.setTimeout(scene.finish, end)
    },
    finish() {
      cancelStart()
      window.clearTimeout(timer)
      scenes.delete(scene)
      if (name !== undefined && namedScenes.get(name) === scene) namedScenes.delete(name)
      for (const restore of undo.reverse()) restore()
      for (const animation of animations) animation.cancel()
      undo.length = 0
      animations.length = 0
    },
  }
  scenes.add(scene)
  if (name !== undefined) namedScenes.set(name, scene)
  return scene
}

/** For a change of the size of the window, after which the measured places are wrong. */
export function finishScenes() {
  for (const scene of [...scenes]) scene.finish()
}

/** The scroll positions in an element, which are lost when it leaves the document. */
export function readScroll(root: Element): () => void {
  const positions = [...root.querySelectorAll('main, textarea, [data-scroller]'), root].flatMap(
    (element) =>
      element.scrollTop || element.scrollLeft
        ? [{ element, top: element.scrollTop, left: element.scrollLeft }]
        : [],
  )
  return () => {
    for (const { element, top, left } of positions) {
      element.scrollTo({ top, left, behavior: 'instant' })
    }
  }
}

/** For a copy of an element, which starts at the top otherwise. */
export function readScrollForCopy(from: Element): (copy: Element) => void {
  const positions = [...from.querySelectorAll('*')].flatMap(
    ({ scrollLeft: left, scrollTop: top }, index) => (left || top ? [{ index, left, top }] : []),
  )
  return (copy) => {
    if (positions.length === 0) return
    const copies = copy.querySelectorAll('*')
    for (const { index, left, top } of positions) {
      copies[index]?.scrollTo({ left, top, behavior: 'instant' })
    }
  }
}

/** Where things go on top of a page while they disappear. */
export function getGhostHost(element: Element): Element | null {
  return element.closest('[data-layer]')?.querySelector(':scope > [data-ghosts]') ?? null
}
