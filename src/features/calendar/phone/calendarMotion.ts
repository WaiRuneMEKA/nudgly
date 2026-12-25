import { fillShifts, getCoverTransform } from '../../../../shared/motionCurves'
import type { LocalDate } from '../../../../shared/localTime'
import { getMonthIndex, getMonthWeeks } from '../../../../shared/monthGrid'
import {
  FADE,
  finishScene,
  prefersReducedMotion,
  readScroll,
  startScene,
  type Scene,
} from '../../../lib/motion'

/**
 * The motion between the year, the months and the days, as in the calendar of iOS: every week of a
 * month goes to its new place. The parts that move are found by their data attributes:
 *
 * - data-row: a week, or the name above the weeks of a month
 * - data-month and data-small-month: the weeks of a month, and those in the year
 * - data-part: everything else
 */
export interface CalendarPlace {
  view: 'year' | 'month' | 'day'
  /** One of the styles of that view */
  style: string
  date: LocalDate
}

const SCENE = 'calendar'
const PARTS = '[data-part], [data-row], [data-month], [data-small-month]'

interface Page extends CalendarPlace {
  root: HTMLElement
  screen: DOMRect
  /** Where everything was. A page that has left has no places any more. */
  boxes: Map<HTMLElement, DOMRect>
  restoreScroll: () => void
}

type Part = [HTMLElement, DOMRect]
type Opacity = [progress: number, opacity: number][]

export const getRowName = (month: number, week: number | 'title') => `${month}:${week}`

function readPage(root: HTMLElement, place: CalendarPlace): Page {
  const screen = root.getBoundingClientRect()
  const boxes = new Map<HTMLElement, DOMRect>()
  for (const element of root.querySelectorAll<HTMLElement>(PARTS)) {
    if (element.closest('[data-ghost]')) continue
    const box = element.getBoundingClientRect()
    const isOnScreen =
      box.bottom > screen.top &&
      box.top < screen.bottom &&
      box.right > screen.left + 1 &&
      box.left < screen.right - 1
    if (isOnScreen) boxes.set(element, box)
  }
  return { ...place, root, screen, boxes, restoreScroll: () => undefined }
}

let left: Page | null = null

/** Call it before React removes a calendar page. */
export function rememberCalendar(root: HTMLElement, place: CalendarPlace) {
  finishScene(SCENE)
  const page = { ...readPage(root, place), restoreScroll: readScroll(root) }
  left = page
  // Something other than a calendar follows, unless it is there in a moment.
  queueMicrotask(() => {
    if (left === page) left = null
  })
}

const getParts = (page: Page, selector: string) =>
  [...page.boxes].filter(([element]) => element.matches(selector))
const getPart = (page: Page, selector: string) => getParts(page, selector)[0]

const toFade = (stops: Opacity): Keyframe[] =>
  stops.map(([offset, opacity]) => ({ offset, opacity }))
const APPEAR: Opacity = [
  [0, 0],
  [1, 1],
]
const DISAPPEAR: Opacity = [
  [0, 1],
  [1, 0],
]
/**
 * Dots, bars and names change over early, while the weeks still move. Only the old ones fade, on top of
 * the new ones, because a fade for each day would be a layer for each day.
 */
const MARKS_DISAPPEAR: Opacity = [
  [0, 1],
  [0.45, 0],
  [1, 0],
]
const toY = (y: number) => `translateY(${y}px)`

/** Moves what follows from the page before to the page of now. */
class Transition {
  readonly scene: Scene
  readonly before: Page
  readonly now: Page
  private readonly under: Element
  private readonly over: Element

  constructor(before: Page, now: Page, under: Element, over: Element) {
    // Before the first change, see startScene.
    const origins = new Map([under, over].map((host) => [host, host.getBoundingClientRect()]))
    this.scene = startScene(SCENE, origins)
    this.before = before
    this.now = now
    this.under = under
    this.over = over
  }

  /** Shows a part of the page before under the bars of the new one, or over them. */
  ghost([element, box]: Part, isOver = false) {
    this.scene.addGhost(isOver ? this.over : this.under, element, box)
    return element
  }

  /** A copy that can leave the scroller that the part is in. The part itself waits. */
  copy([element, box]: Part, isOver = false) {
    const copy = element.cloneNode(true) as HTMLElement
    this.scene.addGhost(isOver ? this.over : this.under, copy, box)
    this.scene.animate(element, [{ opacity: 0 }, { opacity: 0 }])
    return copy
  }

  move(element: HTMLElement, from: number, to: number) {
    this.scene.animate(element, [{ transform: toY(from) }, { transform: toY(to) }])
  }

  fade(element: HTMLElement, stops: Opacity) {
    this.scene.animate(element, toFade(stops))
  }

  /** The buttons that differ change over in their place. */
  fadeBars() {
    // The name of the month goes at once, because the month itself has one.
    const names = this.now.view === 'year' ? ['back', 'menu'] : ['back', 'menu', 'title']
    for (const name of names) {
      const before = getPart(this.before, `[data-part=${name}]`)
      const now = getPart(this.now, `[data-part=${name}]`)
      if (before?.[0].textContent === now?.[0].textContent && name !== 'menu') continue
      // It is there at once in place of the year, which has no name for a month.
      if (now && (name !== 'title' || this.before.view === 'day')) this.fade(now[0], APPEAR)
      if (before) this.fade(this.ghost(before, true), DISAPPEAR)
    }
  }

  /** The letters of the weekdays are at another height. */
  moveWeekdays() {
    const before = getPart(this.before, '[data-part=weekdays]')
    const now = getPart(this.now, '[data-part=weekdays]')
    if (before && now) this.move(now[0], before[1].top - now[1].top, 0)
  }
}

const getBottom = (page: Page) =>
  getPart(page, '[data-part=bottom]')?.[1].top ?? page.root.getBoundingClientRect().bottom

/** The middle of the numbers of a week, or the top of a row without numbers */
function getCenter(page: Page, [element, box]: Part): number {
  const number = element.querySelector<HTMLElement>('[data-part=number]')
  const numberBox = number && page.boxes.get(number)
  return numberBox ? numberBox.top + numberBox.height / 2 : box.top
}

/** The changes of the opacity in one direction, or in the other one */
const turn = (stops: Opacity, isForward: boolean): Opacity =>
  isForward ? stops : stops.map(([at, opacity]): Opacity[0] => [1 - at, opacity]).reverse()

/** The year around a month gets smaller, until the month is one of twelve, or the other way round. */
function zoom(transition: Transition, month: number, year: Page, days: Page, isOut: boolean) {
  const { scene } = transition
  const small = getPart(year, `[data-small-month="${month}"]`)
  const large = getPart(days, `[data-month="${month}"]`)
  const cell = small?.[0].querySelector<HTMLElement>('[data-part=small-days]')
  const cellBox = cell && year.boxes.get(cell)
  if (!small || !large || !cellBox) return false

  const play = (element: HTMLElement, away: Keyframe, here: Keyframe) => {
    scene.animate(element, isOut ? [away, here] : [here, away])
  }
  const fade = (element: HTMLElement, stops: Opacity) => {
    transition.fade(element, turn(stops, isOut))
  }

  for (const part of getParts(year, '[data-part=year]')) {
    const element = isOut ? part[0] : transition.ghost(part)
    scene.setStyle(element, 'transform-origin', '0 0')
    play(
      element,
      { transform: getCoverTransform(part[1], large[1], cellBox, true) },
      { transform: 'translate(0px, 0px) scale(1, 1)' },
    )
    fade(element, [
      [0, 0],
      [0.15, 0],
      [0.6, 1],
      [1, 1],
    ])
  }
  // The two change over while they have about the same size, which is close to the year.
  if (isOut) {
    transition.fade(small[0], [
      [0, 0],
      [0.6, 0],
      [0.92, 1],
      [1, 1],
    ])
  } else {
    transition.fade(small[0], [
      [0, 1],
      [0.2, 0],
      [1, 0],
    ])
  }

  // The list cuts off what is outside of its one month.
  const element = isOut
    ? transition.ghost(large)
    : days.style === 'list'
      ? transition.copy(large)
      : large[0]
  scene.setStyle(element, 'transform-origin', '0 0')
  play(
    element,
    { transform: 'translate(0px, 0px) scale(1, 1)' },
    { transform: getCoverTransform(large[1], cellBox) },
  )
  if (isOut) {
    transition.fade(element, [
      [0, 1],
      [0.55, 1],
      [0.92, 0],
      [1, 0],
    ])
  } else {
    transition.fade(element, [
      [0, 0],
      [0.25, 1],
      [1, 1],
    ])
  }
  // The name keeps its size, and goes with the first day.
  const name = small[0].querySelector<HTMLElement>('[data-part=small-title]')
  const nameBox = name && year.boxes.get(name)
  if (nameBox) {
    const firstDay = getMonthWeeks(month)[0]?.findIndex((day) => day !== null) ?? 0
    const x = large[1].left + (firstDay * large[1].width) / 7 + 12 - nameBox.left
    const y = large[1].top - nameBox.height - 2 - nameBox.top
    play(
      transition.copy([name, nameBox]),
      { transform: `translate(${x}px, ${y}px)` },
      { transform: 'translate(0px, 0px)' },
    )
  }
  if (!isOut) {
    for (const [other] of getParts(days, '[data-month], [data-part=list], [data-row$=title]')) {
      if (other === large[0] || large[0].contains(other)) continue
      transition.fade(other, [
        [0, 0],
        [0.6, 0],
        [1, 1],
      ])
    }
  }
  return true
}

/** The weeks make room for the day, or close again around it. */
function openDay(
  transition: Transition,
  date: LocalDate,
  days: Page,
  day: Page,
  isOpening: boolean,
) {
  const { scene } = transition
  const month = getMonthIndex(date)
  const week = getMonthWeeks(month).findIndex((dates) => dates.includes(date))
  const rows = getParts(days, '[data-row]').sort(([, a], [, b]) => a.top - b.top)
  const tapped = rows.find(([element]) => element.dataset.row === getRowName(month, week))
  const strip = getPart(day, '[data-part=strip]')
  const contents = getParts(day, '[data-part=day]')
  if (!tapped || contents.length === 0) return false
  const top = Math.min(...contents.map(([, box]) => box.top))

  // Without a week above the day, it goes out of sight just above it.
  const up = strip ? getCenter(day, strip) - getCenter(days, tapped) : top - tapped[1].bottom
  const bottom = getBottom(transition.now)
  const firstBelow = rows.find(([, box]) => box.top > tapped[1].top + 1)
  const down = Math.max(0, bottom - (firstBelow?.[1].top ?? bottom))

  /** From the month to the day, or back */
  const move = (element: HTMLElement, distance: number) => {
    transition.move(element, isOpening ? 0 : distance, isOpening ? distance : 0)
  }
  const fade = (element: HTMLElement, stops: Opacity) => {
    transition.fade(element, turn(stops, isOpening))
  }

  // First the day, because the weeks below go over it.
  for (const part of contents) {
    const element = isOpening ? part[0] : transition.ghost(part)
    transition.move(element, isOpening ? bottom - top : 0, isOpening ? 0 : bottom - top)
    fade(element, [
      [0, 0],
      [0.25, 1],
      [1, 1],
    ])
  }
  for (const row of rows) {
    const isBelow = row[1].top > tapped[1].top + 1
    const element = isOpening ? transition.ghost(row) : row[0]
    if (isBelow) {
      scene.setStyle(element, 'background-color', 'var(--bg)')
      if (!isOpening) scene.setStyle(element, 'z-index', '6')
    }
    move(element, isBelow ? down : up)
    if (row === tapped) {
      fade(element, [
        [0, 1],
        [0.2, 1],
        [0.85, 0],
        [1, 0],
      ])
    }
  }
  for (const part of getParts(days, '[data-part=list]')) {
    const element = isOpening ? transition.ghost(part) : part[0]
    move(element, bottom - part[1].top)
  }

  if (strip) {
    const flying = isOpening ? transition.copy(strip, true) : transition.ghost(strip, true)
    transition.move(flying, isOpening ? -up : 0, isOpening ? 0 : -up)
    fade(flying, [
      [0, 0],
      [0.15, 0],
      [0.7, 1],
      [1, 1],
    ])
  }
  transition.moveWeekdays()
  return true
}

/** Another style of the same month: the rows change their height, and what is in them changes over. */
function changeRows(transition: Transition) {
  const { before, now, scene } = transition
  const getRows = (page: Page) =>
    getParts(page, '[data-row]').sort(([, a], [, b]) => a.top - b.top)
  const oldRows = getRows(before)
  const newRows = getRows(now)
  if (newRows.length === 0) return
  const oldByName = new Map(oldRows.map((part) => [part[0].dataset.row, part]))
  const shifts = fillShifts(
    newRows.map((part) => {
      const old = oldByName.get(part[0].dataset.row)
      return old && getCenter(before, old) - getCenter(now, part)
    }),
  )
  const byName = new Map<string | undefined, number>()
  for (const [index, part] of newRows.entries()) {
    const shift = shifts[index] ?? 0
    byName.set(part[0].dataset.row, shift)
    transition.move(now.style === 'list' ? transition.copy(part) : part[0], shift, 0)
  }
  // The old rows cover the new ones, and take their numbers along to the same places. So only what is
  // in them seems to change, and the two never show at once.
  const oldShifts = fillShifts(oldRows.map(([element]) => byName.get(element.dataset.row)))
  const screen = before.screen
  for (const [index, [row, box]] of oldRows.entries()) {
    // The name of a month is as wide as a day.
    const wide = new DOMRect(screen.left, box.top, screen.width, box.height)
    const element = transition.ghost([row, wide])
    scene.setStyle(element, 'padding-left', `${box.left - screen.left}px`)
    scene.setStyle(element, 'padding-right', `${screen.right - box.right}px`)
    scene.setStyle(element, 'background-color', 'var(--bg)')
    transition.move(element, 0, -(oldShifts[index] ?? 0))
    transition.fade(element, MARKS_DISAPPEAR)
  }
  const bottom = getBottom(now)
  for (const part of getParts(before, '[data-part=list]')) {
    transition.move(transition.ghost(part), 0, bottom - part[1].top)
  }
  for (const [element, box] of getParts(now, '[data-part=list]')) {
    transition.move(element, bottom - box.top, 0)
    transition.fade(element, APPEAR)
  }
}

/** Call it when a calendar page is there, with the places for ghosts under and over its bars. */
export function playCalendar(
  root: HTMLElement,
  place: CalendarPlace,
  under: Element,
  over: Element,
) {
  const before = left
  left = null
  if (!before) return
  // Before the next frame, but after everything has scrolled to its place.
  queueMicrotask(() => {
    // The old page is still in the document when React only runs the effects again.
    if (root.isConnected && !before.root.isConnected) {
      play(before, readPage(root, place), under, over)
    }
  })
}

function play(before: Page, now: Page, under: Element, over: Element) {
  const transition = new Transition(before, now, under, over)
  const { scene } = transition

  if (prefersReducedMotion()) {
    transition.ghost([before.root, now.root.getBoundingClientRect()], true)
    before.restoreScroll()
    scene.animate(before.root, toFade(DISAPPEAR), FADE)
    return
  }

  let isDone = false
  if (before.view === 'month' && now.view === 'year') {
    isDone = zoom(transition, getMonthIndex(before.date), now, before, true)
  } else if (before.view === 'year' && now.view === 'month') {
    isDone = zoom(transition, getMonthIndex(now.date), before, now, false)
  } else if (before.view === 'month' && now.view === 'day') {
    isDone = openDay(transition, now.date, before, now, true)
  } else if (before.view === 'day' && now.view === 'month') {
    isDone = openDay(transition, before.date, now, before, false)
  } else if (before.view === 'month' && now.view === 'month') {
    changeRows(transition)
    isDone = true
  }
  if (!isDone) {
    for (const part of getParts(before, '[data-part=day], [data-month], [data-part=year]')) {
      transition.fade(transition.ghost(part), DISAPPEAR)
    }
    for (const [element] of getParts(now, '[data-part=day], [data-month], [data-part=year]')) {
      transition.fade(element, APPEAR)
    }
  }
  transition.fadeBars()
  before.restoreScroll()
}
