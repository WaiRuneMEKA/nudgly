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
 */
export interface Scene {
  animate: (element: Element, keyframes: Keyframe[], options?: KeyframeAnimationOptions) => void
  /** Shows an element that React has removed, or a copy, until the scene ends. */
  addGhost: (host: Element, element: HTMLElement, box?: DOMRect) => void
  /** Styles for the time of the scene */
  setStyle: (element: HTMLElement, name: string, value: string) => void
  finish: () => void
}

const scenes = new Set<Scene>()
const namedScenes = new Map<string, Scene>()

/** Ends the scene with that name, so that places can be measured again. */
export function finishScene(name: string) {
  namedScenes.get(name)?.finish()
}

/** A scene with a name ends the one before with that name. */
export function startScene(name?: string): Scene {
  if (name !== undefined) finishScene(name)
  const animations: Animation[] = []
  const undo: (() => void)[] = []
  const origins = new Map<Element, DOMRect>()
  let end = 0
  let timer: number | undefined
  const keepFor = (ms: number) => {
    if (ms <= end) return
    end = ms
    window.clearTimeout(timer)
    // A timer, because an animation that never runs has no event for its end.
    timer = window.setTimeout(scene.finish, ms)
  }
  const scene: Scene = {
    animate(element, keyframes, options = {}) {
      const timing = { ...SPRING, ...options }
      // It stays at its end until the ghosts are gone.
      animations.push(element.animate(keyframes, { fill: 'both', ...timing }))
      keepFor(Number(timing.duration) + (timing.delay ?? 0) + 20)
    },
    addGhost(host, element, box) {
      if (box) {
        // Once, because measuring between changes would lay out the page each time.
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
    finish() {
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

/** A copy of an element starts at the top otherwise. */
export function copyScroll(from: Element, to: Element) {
  const copies = to.querySelectorAll('*')
  for (const [index, element] of [...from.querySelectorAll('*')].entries()) {
    if (!element.scrollLeft && !element.scrollTop) continue
    const { scrollLeft: left, scrollTop: top } = element
    copies[index]?.scrollTo({ left, top, behavior: 'instant' })
  }
}

/** Where things go on top of a page while they disappear. */
export function getGhostHost(element: Element): Element | null {
  return element.closest('[data-layer]')?.querySelector(':scope > [data-ghosts]') ?? null
}
