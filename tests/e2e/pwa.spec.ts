import { createReadStream, existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { startSignedIn } from './supabase.ts'

interface Manifest {
  id: string
  name: string
  short_name: string
  start_url: string
  scope: string
  display: string
  lang: string
  icons: { src: string; sizes: string; purpose?: string }[]
}

async function pngSize(request: APIRequestContext, url: string) {
  const response = await request.get(url)
  expect(response.headers()['content-type']).toBe('image/png')
  const body = await response.body()
  return `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`
}

test('manifest and icons', async ({ page, request }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const manifest = (await (await request.get(href ?? '')).json()) as Manifest
  expect(manifest).toMatchObject({
    id: '/',
    name: 'Nudgly',
    short_name: 'Nudgly',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    lang: 'en',
  })
  expect(manifest.icons.map((icon) => [icon.sizes, icon.purpose])).toEqual([
    ['192x192', undefined],
    ['512x512', undefined],
    ['512x512', 'maskable'],
  ])
  for (const icon of manifest.icons) {
    expect(await pngSize(request, icon.src)).toBe(icon.sizes)
  }

  const touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
  expect(await pngSize(request, touchIcon ?? '')).toBe('180x180')
  expect(await page.locator('meta[name="viewport"]').getAttribute('content')).not.toMatch(
    /user-scalable|maximum-scale/,
  )
})

test.describe('service worker', () => {
  /** Waits until the service worker is active, which means the app files are cached. */
  async function waitForServiceWorker(page: Page) {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
  }

  const TYPES: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webmanifest': 'application/manifest+json',
  }
  let server: Server
  let origin: string
  let version: number

  // Serves the production build with a service worker that can change between requests.
  test.beforeEach(async ({ context }) => {
    // Expired, the hardest case offline: the app must open although nothing can renew the session.
    await startSignedIn(context, { expiresAt: 1 })
    version = 1
    const worker = await readFile('dist/sw.js', 'utf8')
    server = createServer((request, response) => {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost')
      // Keeps the HTTP cache out of the picture: offline, only the service worker can answer.
      response.setHeader('cache-control', 'no-store')
      if (pathname === '/sw.js') {
        response.setHeader('content-type', 'text/javascript')
        response.end(`${worker}\n// version ${version}`)
        return
      }
      const file = join('dist', pathname)
      const path = pathname !== '/' && existsSync(file) ? file : 'dist/index.html'
      response.setHeader('content-type', TYPES[extname(path)] ?? 'application/octet-stream')
      createReadStream(path).pipe(response)
    })
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))
    origin = `http://localhost:${(server.address() as AddressInfo).port}`
  })

  test.afterEach(() => {
    server.closeAllConnections()
    server.close()
  })

  const markPage = (page: Page) => page.evaluate(() => (document.title = 'not reloaded'))
  const returnToForeground = (page: Page) =>
    page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

  const stopServer = () =>
    new Promise<void>((resolve) => {
      server.close(() => {
        resolve()
      })
      server.closeAllConnections()
    })

  test('the shell opens offline and only app files are cached', async ({ page, request }) => {
    await page.goto(origin)
    await waitForServiceWorker(page)
    // Stopping the server works the same in every browser, unlike offline emulation.
    await stopServer()
    await expect(request.get(origin)).rejects.toThrow()

    await page.goto(`${origin}/tasks`)
    await expect(page.getByText('No Tasks')).toBeVisible()
    await page.goto(origin)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    // A page that is loaded later than the others
    await page.goto(`${origin}/calendars`)
    await expect(page.getByRole('heading', { name: 'Calendars', level: 1 })).toBeVisible()

    const cacheNames = await page.evaluate(() => caches.keys())
    expect(cacheNames).toHaveLength(1)
    expect(cacheNames[0]).toContain('precache')

    // Last, because it leaves the page on the browser's own error page.
    await expect(page.goto(`${origin}/api/keepalive`)).rejects.toThrow()
  })

  test('a full page load of /tasks opens Tasks, like a tapped notification on iOS', async ({
    page,
  }) => {
    await page.goto(`${origin}/settings`)
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await waitForServiceWorker(page)

    await page.goto(`${origin}/tasks`)
    await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible()
    await expect(page.getByText('No Tasks')).toBeVisible()
    await expect(page).toHaveURL(`${origin}/tasks`)
  })

  test('only the tab where Update was pressed reloads', async ({ context }) => {
    const first = await context.newPage()
    await first.goto(origin)
    await waitForServiceWorker(first)
    const second = await context.newPage()
    await second.goto(origin)
    await waitForServiceWorker(second)
    await markPage(first)
    await markPage(second)
    await expect(first.getByText('Update Available')).toBeHidden()
    const status = first.getByRole('status', { includeHidden: true })
    await expect(status).toBeAttached()
    expect(await status.evaluate((e) => e.closest('section')?.offsetHeight)).toBe(0)

    version = 2
    await returnToForeground(first)
    await expect(first.getByText('Update Available')).toBeVisible()
    await expect(second.getByText('Update Available')).toBeVisible()

    await second.getByRole('button', { name: 'Later' }).click()
    await expect(second.getByText('Update Available')).toBeHidden()
    expect(await second.title()).toBe('not reloaded')

    // The first tab was opened before any service worker existed, the hardest case.
    await first.getByRole('button', { name: 'Update' }).click()
    await expect(first).toHaveTitle('Nudgly')
    await expect(first.getByText('Update Available')).toBeHidden()

    await expect(second.getByText('Update Available')).toBeVisible()
    expect(await second.title()).toBe('not reloaded')
    await second.getByRole('button', { name: 'Update' }).click()
    await expect(second).toHaveTitle('Nudgly')
    await expect(second.getByText('Update Available')).toBeHidden()
  })
})
