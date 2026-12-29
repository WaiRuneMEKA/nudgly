import { expect, type Page } from '@playwright/test'

/**
 * Opens the form from the details of an item, and waits until its sheet does not move any more. A button
 * that moves away between mousedown and mouseup gets no click.
 */
export async function openEditSheet(page: Page) {
  await page.getByRole('link', { name: 'Edit', exact: true }).click()
  const sheet = page.locator('[data-layer=sheet]:not([data-ghost])').last()
  await expect(sheet).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
  await expect(sheet).toHaveCSS('transform', 'none')
}
