import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { createBackend } from './app/backend'
import { createAppRouter } from './app/router'
import { createAppUpdater, type AppUpdater } from './lib/appUpdater'
import { readConfig } from './lib/config'
import { createNotificationClicks, type NotificationClicks } from './lib/notificationClicks'
import './styles/index.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

let updater: AppUpdater | undefined
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  updater = createAppUpdater({
    container: navigator.serviceWorker,
    scriptUrl: '/sw.js',
    reload: () => {
      window.location.reload()
    },
  })
  void updater.start()
}

let notificationClicks: NotificationClicks | undefined
if ('serviceWorker' in navigator) {
  notificationClicks = createNotificationClicks(navigator.serviceWorker)
}

const result = readConfig(import.meta.env)
const backend = 'config' in result ? createBackend(result.config) : result

const router = createAppRouter({ backend, updater, notificationClicks })

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
