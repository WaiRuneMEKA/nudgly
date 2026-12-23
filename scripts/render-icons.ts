// Renders the PNG app icons from their SVG sources. Run with: npm run icons
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = new URL('../', import.meta.url)

const icons = [
  { source: 'public/icon.svg', output: 'public/icons/icon-192.png', size: 192 },
  { source: 'public/icon.svg', output: 'public/icons/icon-512.png', size: 512 },
  { source: 'public/icon.svg', output: 'public/icons/apple-touch-icon.png', size: 180 },
  { source: 'assets/icon-maskable.svg', output: 'public/icons/icon-maskable-512.png', size: 512 },
]

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  for (const { source, output, size } of icons) {
    const svg = await readFile(new URL(source, root), 'utf8')
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`)
    await page.screenshot({ path: fileURLToPath(new URL(output, root)) })
    console.log(`${output} (${size}x${size})`)
  }
} finally {
  await browser.close()
}
