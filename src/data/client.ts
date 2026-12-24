import { createContext, useContext } from 'react'
import type { AppClient } from '../lib/supabase'

export const AppClientContext = createContext<AppClient | null>(null)

/** The Supabase client for the queries and mutations of this folder. */
export function useAppClient(): AppClient {
  const client = useContext(AppClientContext)
  if (!client) throw new Error('AppClientContext is missing')
  return client
}
