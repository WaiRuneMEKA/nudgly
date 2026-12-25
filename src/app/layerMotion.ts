import { getReleaseEasing } from '../../shared/motionCurves'
import {
  FADE,
  finishScene,
  prefersReducedMotion,
  readScroll,
  readScrollForCopy,
  startScene,
  type Scene,
} from '../lib/motion'

/**
 * How a layer opens. A search comes from the top, and other pages from the right. A popover fades in
 * itself, because it waits for its place.
 */
export type LayerMotion = 'sheet' | 'push' | 'search' | 'fade' | 'popover'

const SCENE = 'layers'
/** Of the page behind a sheet */
const BEHIND_SCALE = 0.92
/** The page below a new one moves less far. */
const PUSH_SHARE = 0.3
const RELEASE_MS = 300

interface LeftLayer {
  element: HTMLElement
  backdrop: HTMLElement | null
  restoreScroll: () => void
  /** How far down a sheet was already */
  offset: number
  height: number
  behindTop: number
  /** Of the finger that let the sheet go */
  velocity: number
}

const FRAMES = ':scope > [data-layer]:not([data-ghost])'
const getOffset = (element: Element) => new DOMMatrix(getComputedStyle(element).transform).m42
const getDim = (frame: Element) => frame.querySelector<HTMLElement>(':scope > [data-dim]')
/** The page behind is 10px above the sheet, see tokens.css. */
const getBehindTop = (sheet: HTMLElement) => sheet.offsetTop - 10

/** The page behind a sheet that is open so far, from 0 to 1. */
const getBehind = (openness: number, top: number) =>
  `translateY(${top * openness}px) scale(${1 - (1 - BEHIND_SCALE) * openness})`

let left: LeftLayer[] = []

/** Call it before React removes a layer. */
export function rememberLayer(element: HTMLElement) {
  const { previousElementSibling: before } = element
  const layer: LeftLayer = {
    element,
    backdrop: before instanceof HTMLElement && before.matches('[data-backdrop]') ? before : null,
    // Before the opening ends, which can still be going on.
    offset: element.dataset.layer === 'sheet' ? getOffset(element) : 0,
    height: element.offsetHeight,
    behindTop: getBehindTop(element),
    velocity: Number(element.dataset.velocity ?? 0),
    restoreScroll: readScroll(element),
  }
  left.push(layer)
  queueMicrotask(() => {
    left = left.filter((other) => other !== layer)
  })
}

/** The bars of the page below a new one. Read them before the scene changes anything. */
const readBars = (below: Element | undefined) =>
  [...(below?.querySelectorAll<HTMLElement>('header, footer, [data-part=bottom]') ?? [])]
    .filter((bar) => !bar.closest('[data-ghost]'))
    .map((bar) => ({
      bar,
      box: bar.getBoundingClientRect(),
      restoreScroll: readScrollForCopy(bar),
    }))

function moveBelow(
  scene: Scene,
  container: HTMLElement,
  below: HTMLElement | undefined,
  /** Null when it does not move */
  bars: ReturnType<typeof readBars> | null,
  opens: boolean,
) {
  if (!below) return
  scene.setStyle(below, 'visibility', 'visible')
  if (!bars) return
  const away = { transform: `translateX(${-100 * PUSH_SHARE}%)` }
  const here = { transform: 'translateX(0)' }
  scene.animate(below, opens ? [here, away] : [away, here])
  // Its bars stay in place, under those of the new page. As copies, because the page cuts them off.
  for (const { bar, box, restoreScroll } of bars) {
    const copy = bar.cloneNode(true) as HTMLElement
    scene.addGhost(container, copy, box)
    copy.style.zIndex = '0'
    below.after(copy)
    restoreScroll(copy)
    scene.animate(bar, [{ opacity: 0 }, { opacity: 0 }])
  }
}

/** The parts of a page: its bars fade in their place, and what is between them moves. */
function movePage(scene: Scene, frame: HTMLElement, motion: string, opens: boolean) {
  const page = frame.firstElementChild
  const main = page?.querySelector<HTMLElement>(':scope > main')
  const play = (element: Element, away: Keyframe, here: Keyframe) => {
    scene.animate(element, opens ? [away, here] : [here, away])
  }
  if (motion === 'fade' || !(page instanceof HTMLElement) || !main) {
    if (motion === 'push') {
      play(frame, { transform: 'translateX(100%)' }, { transform: 'translateX(0)' })
    } else play(frame, { opacity: 0 }, { opacity: 1 })
    return
  }
  scene.setStyle(main, 'background-color', getComputedStyle(page).backgroundColor)
  scene.setStyle(page, 'background-color', 'transparent')
  if (motion === 'push') {
    play(main, { transform: 'translateX(100%)' }, { transform: 'translateX(0)' })
  } else play(main, { opacity: 0 }, { opacity: 1 })
  for (const bar of page.querySelectorAll<HTMLElement>(':scope > header, :scope > footer')) {
    if (motion === 'search' && bar.matches('header')) {
      play(bar, { transform: 'translateY(-100%)' }, { transform: 'translateY(0)' })
    } else {
      scene.setStyle(bar, 'background-color', 'var(--bg)')
      play(bar, { opacity: 0 }, { opacity: 1 })
    }
  }
}

/** The page behind a sheet, which is only a card when it can be seen at the top. */
function moveBehind(
  scene: Scene,
  sheet: HTMLElement,
  below: HTMLElement | undefined,
  behindTop: number,
  [from, to]: [number, number],
  timing: KeyframeAnimationOptions = {},
) {
  if (sheet.dataset.card === undefined || !below) return
  scene.animate(
    below,
    [{ transform: getBehind(from, behindTop) }, { transform: getBehind(to, behindTop) }],
    timing,
  )
  const dim = getDim(below)
  if (dim) scene.animate(dim, [{ opacity: from }, { opacity: to }], timing)
}

/** Shows how the layer at the top has opened, or how the one above it has closed. */
export function playLayers(container: HTMLElement, change: 'opened' | 'closed') {
  const closed = left.at(-1)
  left = []
  const frames = [...container.querySelectorAll<HTMLElement>(FRAMES)]
  const isReduced = prefersReducedMotion()

  if (change === 'opened') {
    const top = frames.at(-1)
    const below = frames.at(-2)
    const motion = top?.dataset.layer
    if (!top || motion === undefined || motion === 'popover') return
    finishScene(SCENE)
    const origins = new Map([[container, container.getBoundingClientRect()]])
    const height = top.offsetHeight
    const behindTop = getBehindTop(top)
    const bars = motion === 'push' && !isReduced ? readBars(below) : null
    const scene = startScene(SCENE, origins)
    const backdrop = top.previousElementSibling
    if (backdrop?.matches('[data-backdrop]')) {
      scene.animate(backdrop, [{ opacity: 0 }, { opacity: 1 }])
    }
    if (isReduced) {
      if (below) scene.setStyle(below, 'visibility', 'visible')
      scene.animate(top, [{ opacity: 0 }, { opacity: 1 }], FADE)
    } else if (motion === 'sheet') {
      scene.animate(top, [{ transform: `translateY(${height}px)` }, { transform: 'translateY(0)' }])
      moveBehind(scene, top, below, behindTop, [0, 1])
    } else {
      moveBelow(scene, container, below, bars, true)
      movePage(scene, top, motion, true)
    }
    return
  }

  // It is still in the document when only its place in the list has changed.
  if (!closed || closed.element.isConnected) return
  const { element, offset, height, backdrop } = closed
  const motion = element.dataset.layer ?? ''
  if (motion === 'popover') {
    const scene = startScene()
    scene.addGhost(container, element)
    scene.animate(element, [{ opacity: 1 }, { opacity: 0 }], FADE)
    scene.play()
    return
  }
  const below = frames.at(-1)
  finishScene(SCENE)
  const origins = new Map([[container, container.getBoundingClientRect()]])
  const bars = motion === 'push' && !isReduced ? readBars(below) : null
  const scene = startScene(SCENE, origins)
  if (backdrop) {
    scene.addGhost(container, backdrop)
    scene.animate(backdrop, [{ opacity: 1 }, { opacity: 0 }])
  }
  // Without motion it fades where the finger has left it.
  element.style.transform = isReduced && offset > 0 ? `translateY(${offset}px)` : ''
  scene.addGhost(container, element)
  closed.restoreScroll()
  if (isReduced) {
    scene.animate(element, [{ opacity: 1 }, { opacity: 0 }], FADE)
  } else if (motion === 'sheet') {
    const distance = height - offset
    const timing =
      closed.velocity > 0
        ? {
            duration: RELEASE_MS,
            easing: getReleaseEasing(closed.velocity, distance, RELEASE_MS),
          }
        : {}
    scene.setStyle(container, 'background-color', 'var(--sheet-backdrop)')
    scene.animate(
      element,
      [{ transform: `translateY(${offset}px)` }, { transform: `translateY(${height}px)` }],
      timing,
    )
    moveBehind(scene, element, below, closed.behindTop, [1 - offset / height, 0], timing)
  } else {
    moveBelow(scene, container, below, bars, false)
    movePage(scene, element, motion, false)
  }
  // What closes is painted already, and a finger can have moved it until now.
  scene.play()
}

export interface SheetPull {
  move: (offset: number) => void
  /** Back up, when the sheet stays open */
  cancel: () => void
  /** Forgets everything, when the sheet is gone or another animation takes over */
  release: () => void
}

/** Moves a sheet with a finger, together with the page behind it. */
export function pullSheet(sheet: HTMLElement): SheetPull {
  const start = getOffset(sheet)
  finishScene(SCENE)
  const height = sheet.offsetHeight
  const behindTop = getBehindTop(sheet)
  const below = [...(sheet.parentElement?.querySelectorAll<HTMLElement>(FRAMES) ?? [])].at(-2)
  const dim = below && getDim(below)
  let offset = start
  const release = () => {
    sheet.style.transform = ''
    delete sheet.dataset.velocity
    if (below) below.style.transform = ''
    if (dim) dim.style.opacity = ''
  }
  return {
    move(distance) {
      offset = Math.max(0, start + distance)
      const openness = 1 - offset / height
      sheet.style.transform = `translateY(${offset}px)`
      if (below) below.style.transform = getBehind(openness, behindTop)
      if (dim) dim.style.opacity = String(openness)
    },
    cancel() {
      release()
      const scene = startScene(SCENE)
      if (prefersReducedMotion()) return
      scene.animate(sheet, [
        { transform: `translateY(${offset}px)` },
        { transform: 'translateY(0)' },
      ])
      moveBehind(scene, sheet, below, behindTop, [1 - offset / height, 1])
      scene.play()
    },
    release,
  }
}
