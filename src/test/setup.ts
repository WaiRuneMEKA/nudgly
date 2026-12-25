import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(cleanup)

// jsdom has no animations. Without them everything is in its final state at once.
if (typeof Element !== 'undefined') {
  const nothing = () => undefined
  Object.assign(Element.prototype, {
    animate: () => ({ play: nothing, pause: nothing, cancel: nothing }),
    getAnimations: () => [],
  })
}
