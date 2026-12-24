import { expect, type Locator } from '@playwright/test'

export const getColumn = (within: Locator, label: string, column: 'Hours' | 'Minutes') =>
  within
    .getByRole('group', { name: `${label}, wheel` })
    .getByRole('spinbutton', { name: column, exact: true })

/** The number in the band, which only the eye sees */
const getMiddle = (column: Locator) => column.locator('xpath=preceding-sibling::div/span[5]')

/** The button of a time shows it, and is part of its name. An open wheel shows the same. */
export async function expectTime(within: Locator, label: string, time: string) {
  const button = within.getByRole('button', { name: `${label}: ${time}`, exact: true })
  await expect(button).toBeVisible()
  if ((await button.getAttribute('aria-expanded')) !== 'true') return
  const [hours = '', minutes = ''] = time.split(':')
  for (const [name, number] of [
    ['Hours', hours],
    ['Minutes', minutes],
  ] as const) {
    // While the form is being saved, the wheel is not there for screen readers.
    const column = within
      .locator(`[role=group][aria-label="${label}, wheel"]`)
      .locator(`[role=spinbutton][aria-label="${name}"]`)
    await expect(column).toHaveAttribute('aria-valuenow', String(Number(number)))
    await expect(getMiddle(column)).toHaveText(number)
  }
  await expect(button).toBeVisible()
}

/** Opens the wheel unless it is there already, and types both numbers. */
export async function chooseTime(within: Locator, label: string, time: string) {
  const [hours = '', minutes = ''] = time.split(':')
  const button = within.getByRole('button', { name: `${label}: ` })
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
  await getColumn(within, label, 'Hours').pressSequentially(hours)
  await getColumn(within, label, 'Minutes').pressSequentially(minutes)
  await expectTime(within, label, time)
}

/**
 * Turns by a number of rows, as a hand does. The event tells the wheel that it does not turn by itself
 * any more. A real one would leave it to the browser how far it goes.
 */
export const turnByHand = (column: Locator, rows: number) =>
  column.evaluate((element, rows) => {
    element.dispatchEvent(new WheelEvent('wheel'))
    element.scrollBy({ top: rows * 32, behavior: 'instant' })
  }, rows)
