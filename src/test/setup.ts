import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(cleanup)

// jsdom has no animations. Without them everything is in its final state at once.
if (typeof Element !== 'undefined') {
  Object.assign(Element.prototype, {
    animate: () => ({ cancel: () => undefined }),
    getAnimations: () => [],
  })
}
