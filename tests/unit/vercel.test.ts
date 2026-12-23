import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
  rewrites: { source: string; destination: string }[]
}

test.each([
  ['/', true],
  ['/tasks', true],
  ['/some/deep/path', true],
  ['/apiary', true],
  ['/api/keepalive', false],
  ['/assets/missing.js', false],
])('SPA rewrite for %s: %s', (path, expected) => {
  const [rewrite] = config.rewrites
  expect(rewrite?.destination).toBe('/index.html')
  expect(new RegExp(`^${rewrite?.source ?? ''}$`).test(path)).toBe(expected)
})
