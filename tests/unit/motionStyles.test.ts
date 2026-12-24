import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { SPRING_EASING, SPRING_MS } from '../../shared/motionCurves.ts'

it('uses the same spring in the styles and in the code', () => {
  const css = readFileSync('src/styles/index.css', 'utf8')
  expect(css).toContain(`--ease-spring: ${SPRING_EASING};`)
  expect(css).toContain(`sheet-in ${SPRING_MS / 1000}s var(--ease-spring)`)
})
