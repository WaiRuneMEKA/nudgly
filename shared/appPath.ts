function getPath(url: URL, origin: string): string | null {
  const path = url.pathname + url.search + url.hash
  // "/.//example.com" has the right origin, but its path "//example.com" would lead away later.
  return url.origin === origin && !path.startsWith('//') ? path : null
}

/**
 * Returns the path of a link inside the app, or null for anything else. Notifications carry such
 * links, and they must never lead to another site.
 */
export function toAppPath(value: unknown, origin: string): string | null {
  if (typeof value !== 'string' || !value.startsWith('/')) return null
  try {
    // Also resolves tricks such as "//example.com" and "/\example.com" to their real origin.
    return getPath(new URL(value, origin), origin)
  } catch {
    return null
  }
}

/** The same for an absolute URL, for example "https://nudgly.example/tasks" gives "/tasks". */
export function urlToAppPath(value: unknown, origin: string): string | null {
  if (typeof value !== 'string') return null
  try {
    return getPath(new URL(value), origin)
  } catch {
    return null
  }
}
