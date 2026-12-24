import { expect, it } from 'vitest'
import { announceTraversal, forgetTraversal, isShownByBrowser } from './browserTransition'

/** A step in the history. Safari before version 18 does not say whether it has moved the page. */
function step(key: string, hasUAVisualTransition?: boolean) {
  const event = new PopStateEvent('popstate', { state: { key } })
  if (hasUAVisualTransition !== undefined) Object.assign(event, { hasUAVisualTransition })
  window.dispatchEvent(event)
}

it('believes a browser that says whether it moved the page', () => {
  step('a', true)
  expect(isShownByBrowser('a')).toBe(true)
  expect(isShownByBrowser('b')).toBe(false)
  step('b', false)
  expect(isShownByBrowser('b')).toBe(false)
  announceTraversal()
  step('c', true)
  expect(isShownByBrowser('c')).toBe(true)
})

it('takes every step that the app did not start for a swipe in other browsers', () => {
  step('a')
  expect(isShownByBrowser('a')).toBe(true)
  announceTraversal()
  step('b')
  expect(isShownByBrowser('b')).toBe(false)
  step('c')
  expect(isShownByBrowser('c')).toBe(true)
})

it('forgets a step once its page is on the screen', () => {
  step('a', true)
  forgetTraversal()
  expect(isShownByBrowser('a')).toBe(false)
})
