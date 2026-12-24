import { createBrowserRouter } from 'react-router'
import { App, type AppProps } from './App'
import { ErrorPage } from './ErrorPage'

/** A data router, because forms with unsaved changes need its useBlocker. The pages are in routes.tsx. */
export function createAppRouter(props: AppProps) {
  return createBrowserRouter([
    { path: '*', element: <App {...props} />, errorElement: <ErrorPage /> },
  ])
}
