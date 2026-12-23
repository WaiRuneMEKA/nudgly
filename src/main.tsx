import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app/App'
import { createAppUpdater, type AppUpdater } from './lib/appUpdater'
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

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App updater={updater} />
    </BrowserRouter>
  </StrictMode>,
)
