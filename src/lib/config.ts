export interface AppConfig {
  supabaseUrl: string
  supabaseKey: string
  vapidPublicKey: string
}

export type ConfigResult = { config: AppConfig } | { problems: string[] }

function isServerUrl(value: string) {
  try {
    const { protocol, hostname } = new URL(value)
    // A local Supabase has no https.
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1'
    return protocol === 'https:' || (protocol === 'http:' && isLocal)
  } catch {
    return false
  }
}

/**
 * Checks the public settings that are built into the app. The names of missing or malformed ones
 * are shown on screen, because a wrong value would otherwise only leave a blank page.
 */
export function readConfig(env: Record<string, unknown>): ConfigResult {
  const problems: string[] = []
  const read = (name: string, isValid: (value: string) => boolean) => {
    const raw = env[name]
    const value = typeof raw === 'string' ? raw.trim() : ''
    if (!isValid(value)) problems.push(name)
    return value
  }
  const config: AppConfig = {
    supabaseUrl: read('VITE_SUPABASE_URL', isServerUrl),
    // Also keeps a secret key from being used in the browser by mistake.
    supabaseKey: read('VITE_SUPABASE_PUBLISHABLE_KEY', (value) =>
      value.startsWith('sb_publishable_'),
    ),
    vapidPublicKey: read('VITE_VAPID_PUBLIC_KEY', (value) => /^[A-Za-z0-9_-]{87}$/.test(value)),
  }
  return problems.length > 0 ? { problems } : { config }
}
