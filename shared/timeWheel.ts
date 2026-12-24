/** How the numbers of a wheel lie on its cylinder, measured on iOS 18. */
export const ROW_HEIGHT = 32
const ROW_ANGLE = 20.5
const RADIUS = 90
/** Rows above and below the chosen one that can be seen */
export const VISIBLE_ROWS = 4

export type MinuteStep = 1 | 5

/** A number that goes around, such as -1 of 24 hours, which is 23. */
export function wrap(value: number, count: number): number {
  return ((value % count) + count) % count
}

export const getHour = (time: string) => Number(time.slice(0, 2))
export const getMinute = (time: string) => Number(time.slice(3))

/** Whether the numbers of a wheel with that step include the time. */
export function fitsStep(time: string, step: MinuteStep): boolean {
  return getMinute(time) % step === 0
}

/** The other step, or the same when changing it would have to round the time. */
export function toggleStep(time: string, step: MinuteStep): MinuteStep {
  if (step === 5) return 1
  return fitsStep(time, 5) ? 5 : 1
}

export function setHour(time: string, hour: number): string {
  return `${String(hour).padStart(2, '0')}${time.slice(2)}`
}

export function setMinute(time: string, minute: number): string {
  return `${time.slice(0, 3)}${String(minute).padStart(2, '0')}`
}

/** The row in the middle that shows a value, closest to the current one. */
export function getNearestRow(row: number, index: number, count: number): number {
  const distance = wrap(index - Math.round(row), count)
  return Math.round(row) + (distance > count / 2 ? distance - count : distance)
}

/** A number that is typed digit by digit. A digit that cannot belong to it starts a new one. */
export function typeDigit(typed: string, digit: string, last: number): string {
  const next = typed + digit
  return next.length <= 2 && Number(next) <= last ? next : digit
}

export interface RowLook {
  y: number
  scaleY: number
  opacity: number
}

/** The place of a number that is so many rows below the middle, or null on the back of the wheel. */
export function getRowLook(distance: number): RowLook | null {
  const angle = (distance * ROW_ANGLE * Math.PI) / 180
  if (Math.abs(angle) >= Math.PI / 2) return null
  const depth = Math.cos(angle)
  return { y: RADIUS * Math.sin(angle), scaleY: depth, opacity: 0.42 * Math.sqrt(depth) }
}
